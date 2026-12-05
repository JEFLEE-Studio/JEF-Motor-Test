#pragma once

// 联网待机不使用深睡，也不重启处理器；保留无线连接、累计位置和使能输出。
// 当前开发板包未启用自动轻睡，采用无线调制解调器节电、八十兆赫兹及空闲让出处理器。
constexpr uint32_t DEFAULT_SLEEP_AFTER_SECONDS = 180;
constexpr uint32_t DEVICE_WATCHDOG_TIMEOUT_MS = 15000;
constexpr uint32_t WATCHDOG_FEED_INTERVAL_MS = 250;
constexpr uint32_t STANDBY_CPU_MHZ = 80;
uint32_t sleepAfterSeconds = DEFAULT_SLEEP_AFTER_SECONDS;
uint32_t awakeCpuMhz = 240;
uint32_t idleSinceMs = 0;
bool idleTracking = false;
bool deviceSleeping = false;
bool powerClockReady = true;
bool powerWakeRequested = false;             // 网络任务写入时使用状态锁。
bool watchdogReady = false;
esp_reset_reason_t bootResetReason = ESP_RST_UNKNOWN;
esp_task_wdt_user_handle_t motorWatchdog = nullptr;
esp_task_wdt_user_handle_t networkWatchdog = nullptr;

bool resetNeedsZeroConfirmation(esp_reset_reason_t reason) {
  // 普通上电与软件更新延续原来的上电零点约定；异常复位后不能推断真实位置。
  return reason != ESP_RST_POWERON && reason != ESP_RST_EXT && reason != ESP_RST_SW;
}

void initializeDeviceSafety() {
  awakeCpuMhz = getCpuFrequencyMhz();
  bootResetReason = esp_reset_reason();
  if (resetNeedsZeroConfirmation(bootResetReason)) {
    zeroValid = false;
    queueDeviceLog(DeviceLogWarn, "检测到异常复位，保持脱机；请手动摆正后确认零点，禁止自动恢复运动。");
  }
  uint32_t idleMask = 0;
#if CONFIG_ESP_TASK_WDT_CHECK_IDLE_TASK_CPU0
  idleMask |= 1U;
#endif
#if CONFIG_ESP_TASK_WDT_CHECK_IDLE_TASK_CPU1
  idleMask |= 2U;
#endif
  const esp_task_wdt_config_t config = {DEVICE_WATCHDOG_TIMEOUT_MS, idleMask, true};
  esp_err_t result = esp_task_wdt_reconfigure(&config);
  if (result == ESP_ERR_INVALID_STATE) result = esp_task_wdt_init(&config);
  if (result == ESP_OK) result = esp_task_wdt_add_user("motor-progress", &motorWatchdog);
  if (result == ESP_OK) result = esp_task_wdt_add_user("network-progress", &networkWatchdog);
  watchdogReady = result == ESP_OK;
  if (!watchdogReady) {
    if (motorWatchdog) { esp_task_wdt_delete_user(motorWatchdog); motorWatchdog = nullptr; }
    if (networkWatchdog) { esp_task_wdt_delete_user(networkWatchdog); networkWatchdog = nullptr; }
    queueDeviceLog(DeviceLogError, "看门狗初始化失败，禁止启动电机，请检查固件与运行日志。");
  } else {
    queueDeviceLog(DeviceLogInfo, "双任务看门狗已启用：十五秒未恢复进度将异常重启；默认脱机空闲三分钟联网待机。");
  }
}

void feedMotorWatchdog() {
  static uint32_t previousMs = 0;
  const uint32_t nowMs = millis();
  if (motorWatchdog && static_cast<uint32_t>(nowMs - previousMs) >= WATCHDOG_FEED_INTERVAL_MS) {
    previousMs = nowMs;
    esp_task_wdt_reset_user(motorWatchdog);
  }
}

void feedNetworkWatchdog() {
  static uint32_t previousMs = 0;
  const uint32_t nowMs = millis();
  if (networkWatchdog && static_cast<uint32_t>(nowMs - previousMs) >= WATCHDOG_FEED_INTERVAL_MS) {
    previousMs = nowMs;
    esp_task_wdt_reset_user(networkWatchdog);
  }
}

bool motionSafetyReady() {
  if (watchdogReady && powerClockReady && !deviceSleeping) return true;
  snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "保护未就绪或唤醒失败，保持脱机，未执行运动。");
  return false;
}

// 仅由电机任务调用；从不改变使能或脉冲引脚。唤醒失败时保留待处理指令并禁止运动。
bool wakeDevicePower() {
  if (!deviceSleeping && powerClockReady) return true;
  powerClockReady = setCpuFrequencyMhz(awakeCpuMhz) && getCpuFrequencyMhz() == awakeCpuMhz;
  if (!powerClockReady) return false;
  WiFi.setSleep(false);
  deviceSleeping = false;
  idleTracking = false;
  queueDeviceLog(DeviceLogInfo, "设备已唤醒，恢复工作频率；使能状态保持原值。");
  return true;
}

// 指令可能在主循环检查队列后才到达，因此出队前还须确认唤醒；失败不消费指令。
bool prepareControlActivity() {
  idleTracking = false;
  return wakeDevicePower();
}

bool serviceDevicePower(bool activity) {
  if (motionState != MotionState::Idle && !deviceSleeping && powerClockReady) { idleTracking = false; return true; }
  bool requested;
  portENTER_CRITICAL(&networkMux);
  requested = powerWakeRequested;
  powerWakeRequested = false;
  portEXIT_CRITICAL(&networkMux);
  // 运动期间只检查内存标志，避免逐脉冲调用无线接口或调整频率。
  const bool stoppedReleased = USE_ENB_CONTROL && motionState == MotionState::Idle && !driverEnabled &&
      deferredOperation == 0 && !pendingRatios && !pendingSwingSettings && pendingOutputRpm == 0.0;
  const bool eligible = stoppedReleased && !otaInProgress && networkConfigured && WiFi.status() == WL_CONNECTED;
  if (activity || requested || !eligible || sleepAfterSeconds == 0) {
    idleTracking = false;
    return wakeDevicePower();
  }
  if (deviceSleeping) return true;
  const uint32_t nowMs = millis();
  if (!idleTracking) { idleTracking = true; idleSinceMs = nowMs; }
  if (static_cast<uint32_t>(nowMs - idleSinceMs) < sleepAfterSeconds * 1000U) return true;
  // 先开启无线节电；失败时继续保持工作状态，不谎报已经休眠。
  if (!WiFi.setSleep(true)) { idleTracking = false; return true; }
  if (!setCpuFrequencyMhz(STANDBY_CPU_MHZ) || getCpuFrequencyMhz() != STANDBY_CPU_MHZ) {
    WiFi.setSleep(false);
    powerClockReady = false;
    idleTracking = false;
    queueDeviceLog(DeviceLogError, "待机降频失败，尝试恢复频率；恢复前禁止运动。");
    return wakeDevicePower();
  }
  deviceSleeping = true;
  queueDeviceLog(DeviceLogInfo, "设备休眠中：无线保持连接，驱动保持脱机；控制命令将自动唤醒。");
  return true;
}
