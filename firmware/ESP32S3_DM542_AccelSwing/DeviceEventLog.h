#pragma once

// 生产者仅向固定长度队列零等待投递；格式化、环形缓存和网络发送都在网络任务中执行。
// 日志只保存本次上电的数据，不写闪存，不记录无线或控制密码。
constexpr uint16_t DEVICE_LOG_CAPACITY = 48;
constexpr uint16_t DEVICE_LOG_TEXT_BYTES = 160;
constexpr uint8_t DEVICE_LOG_QUEUE_SIZE = 16;
constexpr uint8_t DEVICE_LOG_BATCH = 12;
enum DeviceLogLevel : uint8_t { DeviceLogInfo, DeviceLogWarn, DeviceLogError };
struct DeviceLogEntry {
  uint32_t id;
  uint32_t uptimeMs;
  uint8_t level;
  char text[DEVICE_LOG_TEXT_BYTES];
};
QueueHandle_t deviceLogQueue = nullptr;
DeviceLogEntry deviceLogRing[DEVICE_LOG_CAPACITY] = {};
uint16_t deviceLogHead = 0, deviceLogCount = 0;
uint32_t deviceLogSequence = 0, deviceLogSession = 0, deviceLogDropped = 0;
portMUX_TYPE deviceLogMux = portMUX_INITIALIZER_UNLOCKED;
bool authorizedControl();

void initializeDeviceLogs() {
  deviceLogSession = esp_random();
  deviceLogQueue = xQueueCreate(DEVICE_LOG_QUEUE_SIZE, sizeof(DeviceLogEntry));
}

void queueDeviceLog(DeviceLogLevel level, const char* text) {
  if (!deviceLogQueue || !text) return;
  DeviceLogEntry entry = {};
  entry.uptimeMs = millis();
  entry.level = static_cast<uint8_t>(level);
  size_t length = strnlen(text, DEVICE_LOG_TEXT_BYTES - 1);
  // 截断时回退到完整的中文字节边界，避免向网页发送损坏的编码。
  while (length > 0 && (static_cast<uint8_t>(text[length]) & 0xc0) == 0x80) --length;
  memcpy(entry.text, text, length);
  if (xQueueSend(deviceLogQueue, &entry, 0) != pdTRUE) {
    portENTER_CRITICAL(&deviceLogMux);
    if (deviceLogDropped != UINT32_MAX) ++deviceLogDropped;
    portEXIT_CRITICAL(&deviceLogMux);
  }
}

void drainDeviceLogs() {
  if (!deviceLogQueue) return;
  DeviceLogEntry entry;
  // 单次最多处理八条，积压时留给下一轮，避免长循环占用网络任务。
  for (uint8_t i = 0; i < 8 && xQueueReceive(deviceLogQueue, &entry, 0) == pdTRUE; ++i) {
    if (deviceLogSequence == UINT32_MAX) {
      ++deviceLogSession;
      deviceLogSequence = 0;
      deviceLogHead = deviceLogCount = 0;
    }
    entry.id = ++deviceLogSequence;
    deviceLogRing[deviceLogHead] = entry;
    deviceLogHead = (deviceLogHead + 1) % DEVICE_LOG_CAPACITY;
    if (deviceLogCount < DEVICE_LOG_CAPACITY) ++deviceLogCount;
  }
}

void appendDeviceLogText(String& json, const char* text) {
  for (const unsigned char* p = reinterpret_cast<const unsigned char*>(text); *p; ++p) {
    if (*p == '"' || *p == '\\') { json += '\\'; json += static_cast<char>(*p); }
    else if (*p < 0x20) {
      char escape[7];
      snprintf(escape, sizeof(escape), "\\u%04x", static_cast<unsigned int>(*p));
      json += escape;
    } else json += static_cast<char>(*p);
  }
}

void sendDeviceLogs() {
  if (!authorizedControl()) return;
  if (!deviceLogQueue) { controlServer.send(503, "application/json", "{\"error\":\"日志缓冲初始化失败\"}"); return; }
  uint32_t after = 0;
  if (controlServer.hasArg("after")) {
    const String value = controlServer.arg("after");
    char* end = nullptr;
    const unsigned long long parsed = strtoull(value.c_str(), &end, 10);
    bool digits = value.length() > 0 && value.length() <= 10;
    for (size_t i = 0; i < value.length(); ++i) if (value[i] < '0' || value[i] > '9') digits = false;
    if (!digits || !end || *end != '\0' || parsed > UINT32_MAX) {
      controlServer.send(400, "application/json", "{\"error\":\"日志游标无效\"}"); return;
    }
    after = static_cast<uint32_t>(parsed);
  }
  char session[9];
  snprintf(session, sizeof(session), "%08lx", static_cast<unsigned long>(deviceLogSession));
  const bool restarted = controlServer.hasArg("boot") && controlServer.arg("boot") != session;
  if (restarted || after > deviceLogSequence) after = 0;
  const uint32_t first = deviceLogCount ? deviceLogSequence - deviceLogCount + 1 : 0;
  const uint32_t lost = after && first > after && first - after > 1 ? first - after - 1 : 0;
  uint32_t dropped;
  portENTER_CRITICAL(&deviceLogMux);
  dropped = deviceLogDropped;
  portEXIT_CRITICAL(&deviceLogMux);
  // 缓冲复用且上限固定，最坏转义行也不能让应答无限扩容。
  static String json, line;
  if (!json.reserve(4096) || !line.reserve(1152)) {
    controlServer.send(503, "application/json", "{\"error\":\"日志读取内存不足\"}"); return;
  }
  json = "{\"device\":\"JEF-SWING\",\"protocol\":1,\"bootId\":\"";
  json += session;
  json += "\",\"firstId\":" + String(first) + ",\"lastId\":" + String(deviceLogSequence);
  json += ",\"lost\":" + String(lost) + ",\"queueDropped\":" + String(dropped) + ",\"entries\":[";
  uint32_t next = after;
  uint8_t sent = 0;
  for (uint16_t i = 0; i < deviceLogCount && sent < DEVICE_LOG_BATCH; ++i) {
    const DeviceLogEntry& entry = deviceLogRing[(deviceLogHead + DEVICE_LOG_CAPACITY - deviceLogCount + i) % DEVICE_LOG_CAPACITY];
    if (entry.id <= after) continue;
    line = "{\"id\":" + String(entry.id) + ",\"ms\":" + String(entry.uptimeMs);
    const char* levels[] = {"info", "warn", "error"};
    line += ",\"level\":\"";
    line += entry.level < 3 ? levels[entry.level] : "info";
    line += "\",\"text\":\"";
    appendDeviceLogText(line, entry.text);
    line += "\"}";
    if (json.length() + line.length() + 128 > 4096) break;
    if (sent) json += ',';
    json += line;
    next = entry.id;
    ++sent;
  }
  json += "],\"nextAfter\":" + String(next) + ",\"more\":";
  json += next < deviceLogSequence ? "true}" : "false}";
  controlServer.sendHeader("Cache-Control", "no-store");
  controlServer.send(200, "application/json; charset=utf-8", json);
}
