/**
 * [WHY]: 主窗口（index.html）编排：启动器网格 + 三态运行时引导卡（对齐上游
 *        「运行时隐形」——工程 UI 只在未部署/下载/失败时浮现）+ 拖入即装。
 *        投屏与设置是独立窗口（screen.html / settings.html）。
 * [INPUT]: ui/core/apk.js 的 parseApk（安装前取元数据）；js/launcher.js（网格/
 *          toast）；engine_status / engine_prepare / engine_start / launcher_launch；
 *          install-progress 事件（Rust 安装进度）；Tauri API（invoke/拖放/dialog）。
 * [OUTPUT]: openScreenWindow()/openSettingsWindow() 创建或聚焦对应窗口；聚焦
 *           已开着的投屏窗口时发 `screen-restart`（screen.js 消费，重建失效的会话）；
 *           installFiles() 拖入/选文件/argv 的统一安装入口（拖入即装，对齐上游）。
 * [BOUND]: 主窗口不做投屏画布与设置表单（screen.js / settings.js 专责）；
 *           手动启停引擎与诊断在设置页，主窗口只保留「准备」一键；
 *           深链接/--launch 的 pendingLaunch 流保留（引擎自动点火后启动应用并开投屏）。
 * [PROTOCOL]: 新增交互组件时同步 ui/AGENTS.md 与 index.html 结构。
 */
import { parseApk } from '../core/apk.js';
import { initLauncher, toast } from './launcher.js';

const invoke = window.__TAURI__.core.invoke;
const flog = (m) => invoke('frontend_log', { message: m }).catch(() => {});

/* ===== 主窗口：启动器（网格数据在 launcher.js，这里只管编排） ===== */

const els = {
  errorMessage: document.getElementById('error-message'),
  errorCard: document.getElementById('error-card'),
  status: document.getElementById('status'),
  engineBadge: document.getElementById('engine-badge'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  statusDevice: document.getElementById('status-device'),
  emptyHint: document.getElementById('empty-hint'),
  dropOverlay: document.getElementById('drop-overlay'),
  guideCard: document.getElementById('guide-card'),
  guideTitle: document.getElementById('guide-title'),
  guideSub: document.getElementById('guide-sub'),
  dlWrap: document.getElementById('dl-wrap'),
  dlFill: document.getElementById('dl-fill'),
  dlLabel: document.getElementById('dl-label'),
  btnPrepare: document.getElementById('btn-prepare'),
  btnScreen: document.getElementById('btn-screen'),
};

let installing = false;
let launcher = null;

/* 安装进行中的 toast 句柄表：install-progress 事件按 path 分发刷新 */
const installToasts = new Map();

/** 统一安装入口：解析 → x86 拦截 → app_install → 刷网格（拖入/选文件/argv 共用） */
async function installOne(path, idx = 1, total = 1) {
  if (installing) {
    toast('已有安装任务在进行', 'info');
    return;
  }
  installing = true;
  const name = path.split('/').pop();
  const seq = total > 1 ? `（${idx}/${total}）` : '';
  // sticky 进度 toast：从「传输中」百分比到结果，同一条内演进不叠加
  const t = toast(`${seq}正在安装 ${name}`, 'info', '', { progress: null, sticky: true });
  installToasts.set(path, t);
  try {
    const meta = await parseApk(path);
    if (meta.abis.length > 0 && !meta.abis.includes('arm64-v8a')) {
      t.update({ title: `${seq}无法安装 ${name}`, type: 'error', body: '此应用仅含 x86 原生库，Apple Silicon 版不支持运行' });
      return;
    }
    await invoke('app_install', {
      path,
      meta: {
        package: meta.package,
        label: meta.label,
        versionName: meta.versionName,
        versionCode: meta.versionCode,
        activity: meta.launchActivity || '',
        abis: meta.abis,
        minSdk: meta.minSdk,
        sizeBytes: meta.sizeBytes,
        iconPng: meta.iconPng
          ? btoa(String.fromCharCode(...new Uint8Array(meta.iconPng)))
          : '',
        orientation: meta.orientation || '',
        sourcePath: path,
      },
    });
    t.update({ title: `${seq}「${meta.label}」已安装`, type: 'ok' });
    launcher?.refresh();
  } catch (e) {
    t.update({ title: `${seq}安装失败：${name}`, type: 'error', body: String(e?.message ?? e) });
  } finally {
    installToasts.delete(path);
    installing = false;
  }
}

async function installFiles(paths) {
  const apks = (paths || []).filter((p) => /\.(apk|apks|xapk)$/i.test(p));
  if (!apks.length) {
    toast('只能拖入 .apk 文件', 'error');
    return;
  }
  for (let i = 0; i < apks.length; i += 1) {
    await installOne(apks[i], i + 1, apks.length); // eslint-disable-line no-await-in-loop
  }
}

async function pickApk() {
  try {
    const paths = await window.__TAURI__.dialog.open({
      multiple: true,
      filters: [{ name: 'APK 安装包', extensions: ['apk', 'apks', 'xapk'] }],
    });
    if (paths) await installFiles(paths);
  } catch (e) {
    toast(`选择文件失败：${e}`, 'error');
  }
}

/* 安装进度事件：push 带百分比，pm 安装阶段转不确定态 */
window.__TAURI__.event.listen('install-progress', (ev) => {
  const p = ev.payload || {};
  const t = installToasts.get(p.path);
  if (!t) return;
  if (p.phase === 'push') t.update({ progress: typeof p.percent === 'number' ? p.percent : 0 });
  else if (p.phase === 'install') t.update({ progress: null });
});

/** 可自动点火的引擎态：ready（没开过机）与 stopped（手动停止 / 空闲回收 / 异常退出之后） */
const ignitable = (phase) => phase === 'ready' || phase === 'stopped';

/** 启动请求，网格/菜单单击、--launch、深链接三个入口共用：引擎 booted 直接启动；
 *  否则挂 pending 并立即点火。stopped 也在这里点——「点卡片自动开机」对已停机的
 *  引擎同样成立；不交给轮询，引导中崩溃会落回 stopped，轮询点火会无限重拉 */
async function launchFromGrid(pkg) {
  const s = await invoke('engine_status');
  if (s.phase === 'booted') {
    fireLaunch(pkg);
    return;
  }
  pendingLaunchPkg = pkg;
  els.statusText.textContent = `等待引擎就绪，将自动启动 ${pkg}…`;
  if (ignitable(s.phase)) {
    invoke('engine_start', { cold: false }).then(renderEngine).catch((e) => {
      els.statusText.textContent = `自动启动引擎失败：${e}`;
    });
  }
}

async function fireLaunch(pkg) {
  try {
    await invoke('launcher_launch', { package: pkg });
    await invoke('app_record_launch', { package: pkg }).catch(() => {});
    launcher?.refresh();
    openScreenWindow();
  } catch (e) {
    els.statusText.textContent = `启动 ${pkg} 失败：${e}`;
  }
}

/* ===== 主窗口：三态运行时引导卡（未部署 / 下载中 / 失败；正常态隐藏） ===== */

let preparing = false; // engine_prepare 进行中的本地态（引擎侧无此 phase）

function onDlProgress(ev) {
  const p = ev.payload;
  els.dlWrap.hidden = false;
  els.dlFill.style.width = `${Math.min(100, (p.downloaded * 100) / Math.max(1, p.total)).toFixed(1)}%`;
  els.dlLabel.textContent = `${p.pkg}：${(p.downloaded / 1e6).toFixed(0)} / ${(p.total / 1e6).toFixed(0)} MB（${p.phase}）`;
}

/** 引擎状态五态映射（标题栏徽章 + 底部状态栏 + 空态提示共用） */
function engineView(phase) {
  switch (phase) {
    case 'not_prepared': return { badge: '需要部署', cls: '', dot: 'err', text: '运行时未部署 —— 点「准备运行时」一键完成', hint: '先把运行时准备好：点下方「准备运行时」' };
    case 'ready': return { badge: '待开机', cls: '', dot: 'warn', text: '运行时已就绪 —— 安装 APK 或单击应用卡片会自动开机', hint: '运行时就绪：拖入 APK 或点右上角「安装 APK」开始' };
    case 'booting': return { badge: '引导中', cls: '', dot: 'warn', text: '正在引导 Android…', hint: '引擎引导中，稍候片刻' };
    case 'booted': return { badge: 'Android 15', cls: 'ok', dot: 'ok', text: '运行时已就绪 · Android 15', hint: '所有应用共享同一运行时，第二个应用的启动几乎是瞬时的' };
    case 'stopped': return { badge: '已停止', cls: '', dot: '', text: '运行时已停止 —— 单击应用卡片会自动开机', hint: '引擎已停止，单击应用卡片会自动开机' };
    default: return { badge: '', cls: '', dot: '', text: '', hint: '' };
  }
}

let lastPhase = '';

function renderEngine(s) {
  // 引导卡三态：not_prepared / preparing / 失败重试浮出，其余隐藏
  renderGuide(s);

  // 标题栏徽章 + 底部状态栏（M7）
  const v = engineView(s.phase);
  if (els.engineBadge) {
    els.engineBadge.hidden = !v.badge;
    els.engineBadge.textContent = v.badge;
    els.engineBadge.className = `engine-badge ${v.cls}`;
  }
  if (els.statusText) {
    els.statusText.textContent = v.text;
    els.statusDot.className = `dot ${v.dot}`;
  }
  if (els.statusDevice) {
    els.statusDevice.hidden = s.phase !== 'booted';
    els.statusDevice.textContent = s.phase === 'booted' ? 'emulator-5554' : '';
  }
  if (els.btnScreen) {
    els.btnScreen.disabled = s.phase !== 'booting' && s.phase !== 'booted';
  }
  // 空态提示跟随引擎态（launcher 只管渲染，文案语义在编排层）
  if (v.hint && lastPhase !== s.phase) {
    const hint = document.getElementById('empty-hint');
    if (hint) hint.textContent = v.hint;
  }
  lastPhase = s.phase;

  // --launch 流：引擎就绪自动点火，booted 后启动目标应用。
  // 轮询只在 ready 点火（运行时刚准备好时接着启动挂起的请求）；stopped 的点火只由
  // launchFromGrid 做——引导中崩溃会落回 stopped，轮询点火会无限重拉
  if (pendingLaunchPkg && s.phase === 'ready') {
    invoke('engine_start', { cold: false }).then(renderEngine).catch(() => {});
  }
  if (pendingLaunchPkg && s.phase === 'booted') firePendingLaunch();
}

function renderGuide(s) {
  // preparing 本地态优先：覆盖 not_prepared/ready 的展示，直到 prepare 返回
  if (preparing) return;
  if (s.phase === 'not_prepared') {
    els.guideCard.hidden = false;
    els.guideTitle.textContent = '安卓运行时未部署';
    els.guideSub.textContent = '一键下载模拟器与系统镜像（约 2.2 GB，支持断点续传），只需一次';
    els.btnPrepare.textContent = '准备运行时';
    els.btnPrepare.hidden = false;
    els.dlWrap.hidden = true;
    els.guideCard.classList.remove('guide-error');
  } else if (s.phase === 'ready' && s.error) {
    els.guideCard.hidden = false;
    els.guideTitle.textContent = '准备或启动出现问题';
    els.guideSub.textContent = String(s.error);
    els.btnPrepare.textContent = '重试';
    els.btnPrepare.hidden = false;
    els.dlWrap.hidden = true;
    els.guideCard.classList.add('guide-error');
  } else {
    els.guideCard.hidden = true;
    els.dlWrap.hidden = true;
  }
}

async function doPrepare() {
  els.btnPrepare.hidden = true;
  els.guideCard.classList.remove('guide-error');
  els.guideCard.hidden = false;
  els.guideTitle.textContent = '正在准备运行时…';
  els.guideSub.textContent = '网络慢时可以中断，重新点「准备运行时」会续传';
  preparing = true;
  try {
    await invoke('engine_prepare');
  } catch (e) {
    els.guideTitle.textContent = '准备失败';
    els.guideSub.textContent = String(e);
    els.btnPrepare.textContent = '重试';
    els.btnPrepare.hidden = false;
    els.guideCard.classList.add('guide-error');
  } finally {
    preparing = false;
    try { renderEngine(await invoke('engine_status')); } catch (_) { /* 状态读取失败下次轮询恢复 */ }
  }
}

/** --launch / 深链接 / 网格共用的启动落点 */
let pendingLaunchPkg = null;
async function firePendingLaunch() {
  const pkg = pendingLaunchPkg;
  pendingLaunchPkg = null;
  await fireLaunch(pkg);
}

/** 打开（或聚焦）独立投屏窗口；尺寸记忆存 localStorage */
function openScreenWindow() {
  const { WebviewWindow } = window.__TAURI__.webviewWindow;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('screen-win-size') ?? 'null'); } catch (_) { /* 脏数据当无 */ }
  const win = new WebviewWindow('screen-main', {
    url: 'screen.html',
    title: '投屏 - ApkStart',
    width: saved?.w ?? 480,
    height: saved?.h ?? 854,
    center: !saved,
    resizable: true,
    minWidth: 270,
    minHeight: 480,
  });
  win.once('tauri://error', async () => {
    // 标签已存在时创建会失败。取已有窗口只能用 getByLabel：打包进应用的接口没有 fromLabel
    const existing = await WebviewWindow.getByLabel('screen-main');
    await existing?.setFocus();
    // 已开着的窗口可能停在上一轮断掉的会话上（引擎停机/崩溃后没关窗）：通知它重建
    await existing?.emit('screen-restart');
  });
}

function openSettingsWindow() {
  const { WebviewWindow } = window.__TAURI__.webviewWindow;
  const win = new WebviewWindow('settings-main', {
    url: 'settings.html',
    title: '设置 - ApkStart',
    width: 560,
    height: 720,
    resizable: false,
  });
  win.once('tauri://error', async () => {
    const existing = await WebviewWindow.getByLabel('settings-main');
    await existing?.setFocus();
  });
}

/* ===== 主窗口初始化 ===== */

function initMainWindow() {
  // 启动器：网格/搜索/右键/欢迎弹窗；启动回调带引擎自动点火，设置回调给欢迎弹窗
  launcher = initLauncher({ onLaunch: launchFromGrid, onPick: pickApk, onOpenSettings: openSettingsWindow });

  document.getElementById('btn-install-pick')?.addEventListener('click', pickApk);
  document.getElementById('btn-install-empty')?.addEventListener('click', pickApk);
  els.engineBadge?.addEventListener('click', openSettingsWindow);
  els.btnPrepare?.addEventListener('click', doPrepare);
  els.btnScreen?.addEventListener('click', openScreenWindow);

  window.__TAURI__.event.listen('dl-progress', onDlProgress);
  setInterval(async () => {
    try { renderEngine(await invoke('engine_status')); } catch (_) { /* 未挂载时忽略 */ }
  }, 1500);

  // argv 双击 .apk：直接安装（名副其实的「双击即装」）
  window.__TAURI__.core.invoke('apksys_argv_path')
    .then((argPath) => { if (argPath) installFiles([argPath]); })
    .catch(() => {});

  // `--screen` 自动开投屏窗
  window.__TAURI__.core.invoke('apksys_argv_flag', { name: '--screen' })
    .then((on) => { if (on) openScreenWindow(); })
    .catch(() => {});

  // `--launch <包名>`（.app 包装器双击入口）与 deep-link（apkstart://launch/<包名>）：
  // 与网格单击同走 launchFromGrid——只挂 pending 的话，引擎 stopped 态没人点火
  window.__TAURI__.core.invoke('apksys_argv_value', { name: '--launch' })
    .then((pkg) => { if (pkg) launchFromGrid(pkg); })
    .catch(() => {});

  window.__TAURI__.event.listen('launch-request', (ev) => { launchFromGrid(ev.payload); });
}

/* ===== 拖入即装：全窗覆盖层（dragDepth 防子元素抖动，上游同款） ===== */

function initDragInstall() {
  const overlay = els.dropOverlay;
  if (!overlay) return;
  // Tauri 原生拖放事件才带真实路径（webview File.path 在 Tauri v2 不可用）；
  // 覆盖层只负责视觉显隐
  const webview = window.__TAURI__.webviewWindow.getCurrentWebviewWindow();
  webview.onDragDropEvent((event) => {
    if (event.payload.type === 'enter' || event.payload.type === 'over') {
      overlay.hidden = false;
    } else if (event.payload.type === 'leave') {
      overlay.hidden = true;
    } else if (event.payload.type === 'drop') {
      overlay.hidden = true;
      installFiles(event.payload.paths || []);
    }
  });
}

/* ===== 分发 ===== */

flog('main.js 顶层已执行');
window.addEventListener('error', (e) => {
  invoke('frontend_log', { message: `${e.message} @ ${e.filename}:${e.lineno}` }).catch(() => {});
});

try {
  initDragInstall();
  initMainWindow();
} catch (e) {
  invoke('frontend_log', { message: `init: ${e?.message ?? e}` }).catch(() => {});
}
