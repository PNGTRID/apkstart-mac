/**
 * [WHY]: 设置窗口（settings.html）：统一设置（GPU / 内存 / 空闲自动关机 /
 *        共享目录 / MCP 权限 / 开机自启）+ MCP 服务卡（端点/Token）+
 *        运行时诊断（环境检查 / 日志 / 停止引擎）——主窗口不做调试台的落点。
 * [INPUT]: settings_get / settings_set 命令（AppSettings camelCase）；
 *          autostart 插件；mcp_info / mcp_copy_token；doctor_probe /
 *          engine_log_tail / engine_stop / engine_status；入口 = 托盘「设置…」、
 *          主窗口徽章与欢迎弹窗。
 * [OUTPUT]: 无对外接口；保存即写 settings.json（MCP 权限/共享开关即时生效）。
 * [BOUND]: GPU 与内存需重启引擎生效（set-note 文案负责说明）；字段级校验不做
 *          （后端 serde 默认兜底脏值）；窗口关闭不停任何服务；诊断只探测不修复。
 * [PROTOCOL]: 新增设置项须同步 settings.rs AppSettings 与 src-tauri/AGENTS.md。
 */

/* 1500ms 引擎状态轮询句柄（停止按钮可用性 + 诊断区联动） */
let engineTimer = null;

/** 页面入口：settings.html 唯一消费者（三模板拆分后不再经 main.js 分流） */
function initSettingsWindow() {
  const invoke = window.__TAURI__.core.invoke;
  const els = {
    card: document.getElementById('settings-card'),
    gpu: document.getElementById('set-gpu'),
    ram: document.getElementById('set-ram'),
    idle: document.getElementById('set-idle'),
    share: document.getElementById('set-share'),
    mcpB: document.getElementById('set-mcp-b'),
    autostart: document.getElementById('autostart-chk'),
    save: document.getElementById('btn-set-save'),
    status: document.getElementById('set-status'),
    endpoint: document.getElementById('mcp-endpoint'),
    mcpStatus: document.getElementById('mcp-status'),
    btnToken: document.getElementById('btn-mcp-token'),
    probeList: document.getElementById('probe-list'),
    btnProbe: document.getElementById('btn-probe'),
    btnLog: document.getElementById('btn-log'),
    engineLog: document.getElementById('engine-log'),
    btnStop: document.getElementById('btn-engine-stop'),
  };
  if (!els.card) return;

  initSettingsForm(els, invoke);
  initMcpCard(els, invoke);
  initDiagnostics(els, invoke);
}

/* ===== 设置表单：读取 / 保存 / 自启 ===== */

function initSettingsForm(els, invoke) {
  // 读取设置并填充；autostart 由插件自管（LaunchAgent），与 settings.json 分离
  Promise.all([invoke('settings_get'), invoke('plugin:autostart|is_enabled').catch(() => null)])
    .then(([s, auto]) => {
      els.gpu.value = s.gpuMode ?? 'auto';
      els.ram.value = String(s.ramMb ?? 0);
      els.idle.value = String(s.idleShutdownMin ?? 0);
      els.share.checked = s.shareEnabled !== false;
      els.mcpB.checked = s.mcpLevel === 'b';
      if (auto !== null) els.autostart.checked = !!auto;
      else els.autostart.disabled = true;
    })
    .catch((e) => { els.status.textContent = `设置读取失败：${e}`; });

  els.autostart.addEventListener('change', () => {
    const cmd = els.autostart.checked ? 'plugin:autostart|enable' : 'plugin:autostart|disable';
    invoke(cmd).catch(() => { els.autostart.checked = !els.autostart.checked; });
  });

  els.save.addEventListener('click', async () => {
    els.save.disabled = true;
    try {
      await invoke('settings_set', {
        settings: {
          gpuMode: els.gpu.value,
          ramMb: Number(els.ram.value) || 0,
          idleShutdownMin: Math.max(0, Math.floor(Number(els.idle.value) || 0)),
          shareEnabled: els.share.checked,
          shareDir: '~/ApkStartShared',
          mcpLevel: els.mcpB.checked ? 'b' : 'a',
        },
      });
      els.status.textContent = '已保存：MCP 权限与共享开关即时生效；GPU / 内存重启引擎后生效';
    } catch (e) {
      els.status.textContent = `保存失败：${e}`;
    } finally {
      els.save.disabled = false;
    }
  });
}

/* ===== MCP 服务卡：端点 / Token / 权限状态 ===== */

function initMcpCard(els, invoke) {
  invoke('mcp_info')
    .then((info) => {
      els.endpoint.textContent = info.endpoint;
      els.mcpStatus.textContent = `服务运行中：仅本机可达，当前权限 ${info.level === 'b' ? 'B（含输入控制）' : 'A（仅管理操作）'}`;
    })
    .catch((e) => {
      els.mcpStatus.textContent = `服务状态获取失败：${e}`;
    });
  els.btnToken.addEventListener('click', async () => {
    try {
      await invoke('mcp_copy_token');
      els.btnToken.textContent = '已复制 ✓';
      setTimeout(() => { els.btnToken.textContent = '复制 Token'; }, 2000);
    } catch (e) {
      els.mcpStatus.textContent = `复制失败：${e}`;
    }
  });
}

/* ===== 诊断：环境检查 / 日志 / 停止引擎 ===== */

function initDiagnostics(els, invoke) {
  const renderProbe = (probe) => {
    els.probeList.innerHTML = probe.summary
      .map((l) => `<li class="probe-line ${l.ok ? 'probe-line-ok' : 'probe-line-bad'}">${l.ok ? '✓' : '✗'} ${l.text}</li>`)
      .join('');
  };
  const doProbe = async () => {
    try {
      renderProbe(await invoke('doctor_probe'));
    } catch (e) {
      els.probeList.innerHTML = `<li class="probe-line probe-line-bad">环境检查失败：${e}</li>`;
    }
  };
  els.btnProbe.addEventListener('click', doProbe);
  doProbe();

  els.btnLog.addEventListener('click', async () => {
    els.engineLog.hidden = !els.engineLog.hidden;
    if (!els.engineLog.hidden) {
      els.engineLog.textContent = await invoke('engine_log_tail');
      els.engineLog.scrollTop = els.engineLog.scrollHeight;
    }
  });

  // 停止按钮可用性跟随引擎态（booting/booted 才可停）
  const tick = async () => {
    try {
      const s = await invoke('engine_status');
      els.btnStop.disabled = s.phase !== 'booting' && s.phase !== 'booted';
    } catch (_) { /* 引擎未挂载时保持禁用 */ }
  };
  els.btnStop.addEventListener('click', async () => {
    els.btnStop.disabled = true;
    try {
      await invoke('engine_stop');
      els.status.textContent = '引擎已停止';
    } catch (e) {
      els.status.textContent = `停止失败：${e}`;
    } finally {
      tick();
    }
  });
  engineTimer = setInterval(tick, 1500);
  tick();
}

initSettingsWindow();
