// 固件版本：1.17.4（2026-11-25）
// 本版新增：从 USB 烧录的独立配置分区读取 Wi-Fi 和设备名。
// 固件版本：1.17.4（panel-13），2026-11-25
// 使能极性更正：低电平使能、高电平脱机；使能后至少等待300毫秒再发脉冲。
// 本版更新：在网络状态接口上报Wi-Fi连接状态与RSSI，供网页四格信号使用；不调整电机控制。
// 本版修复：所有模式共用真实使能建立期限；目标归零、切换模式及回零不能绕过等待；脉冲层再次拦截。
// 本版更新：双任务十五秒看门狗；联网脱机空闲默认三分钟进入八十兆赫兹待机；异常复位锁定零点。
// 本版更新：删除应用层串口打印，保留串口控制；有界事件队列与网页增量日志，不写闪存。
// 本版新增：双核占用与内存每秒采样，状态缓冲复用；运动规则保持。
// 前版修正：柔和摇摆严格共用页面最高速度，默认三十五输出转；按每半程角度增幅。
// 三阶段比例参与柔和曲线，周期不足时延长规划周期，脉冲输出层再次限速。
// 保留离线红闪、联网随机RGB呼吸、运行RGB轮换。
// 每种颜色呼吸两秒，前后颜色重叠百分之七十，最多四段呼吸同时平滑混色；灯效独立任务刷新，不改动电机运动控制。
// 保留固定周期S曲线柔和渐强摇摆、运动上限校验、平滑回零及曲线参数复位。
// 默认完整周期一点零零秒，支持零点一零至五点零零秒；每圈脉冲默认八百，可在零点脱机时调整。
/*
 * 代码版本：v1.17.4（2026-11-25）
 * 本版更新：
 * 一、单侧最大摆角可在二十至九十度设置，默认七十八度，运行中在零速端点生效。
 * 二、新增幅度递增：从左三十度起，每次换向增加一至十度，默认增加五度。
 * 三、递增目标不超过最大摆角；达到上限后保持左右相同的最大幅度。
 * 四、复位先使用当前减速比完整回到原始零点，再恢复十五比一、七十八度和五度增量。
 * 五、复位同时恢复三十五转、三成加速四成匀速三成减速，并关闭幅度递增。
 * 六、保留无线状态灯、全部运动模式、急停、脱机和无线更新，不改动无线凭据。
 * 提醒：软件摆角设置必须符合实际机械行程；使能脱机不切断供电母线。
 * 当前为唯一带无线更新的工作版本，后续直接在此文件上迭代。
 */

#include <Arduino.h>
#include <esp_timer.h>
#include <esp_task_wdt.h>
#include <esp_system.h>
#include <esp_heap_caps.h>
#include <freertos/idf_additions.h>
#include <esp_random.h>
#include <math.h>
#include <WiFi.h>
#include <ArduinoOTA.h>
#include <esp_arduino_version.h>
#include <esp32-hal-rgb-led.h>
#include <esp_ota_ops.h>
#include <esp_partition.h>
#include <WebServer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>
#include <stdlib.h>

// ==================== 无线更新配置区 ====================
// 请填写家中二点四吉赫兹无线网络，电脑必须能通过局域网访问开发板。
// 更新密码请自行设置，不能留空；不要将包含真实密码的程序公开分享。
constexpr char WIFI_SSID[] = "";
constexpr char WIFI_PASSWORD[] = "";
constexpr char OTA_PASSWORD[] = "11112222";
constexpr char OTA_HOSTNAME[] = "JEF-MOTOR"; // 网络端口显示的设备名
constexpr uint16_t OTA_PORT = 3232;
constexpr uint32_t WIFI_RETRY_MS = 3000;       // 连接失败后五秒再尝试

// ==================== 板载无线状态灯 ====================
// 常见 ESP32-S3 Super Mini 的可编程彩灯使用四十八号引脚；不同批次请以原理图为准。
// 电源指示灯通常直接连接电源，无法由本程序控制；这里控制的是可编程指示灯。
constexpr bool WIFI_LED_IS_RGB = true;         // 彩灯填 true，普通单色灯填 false
constexpr uint8_t WIFI_LED_PIN = 48;           // 若板载灯引脚不同，仅修改此处
constexpr uint8_t WIFI_LED_ACTIVE_LEVEL = LOW; // 仅对普通单色灯生效，低电平点亮填 LOW
constexpr uint8_t WIFI_LED_BRIGHTNESS = 32;    // 彩灯最高亮度，取值零至二百五十五，默认降低亮度
constexpr uint32_t WIFI_LED_BLINK_MS = 100;    // 未联网时每一百毫秒切换亮灭，完整周期二百毫秒
constexpr uint32_t WIFI_LED_RUN_MS = 100;      // 运行时每一百毫秒切换红、绿、蓝
constexpr uint32_t WIFI_LED_BREATH_MS = 2000;  // 每种颜色完整呼吸时长，两秒
constexpr uint8_t WIFI_LED_OVERLAP_PERCENT = 70; // 相邻颜色首尾重叠百分之七十
constexpr uint32_t WIFI_LED_FRAME_MS = 20;     // 呼吸曲线每二十毫秒刷新一次
constexpr uint32_t WIFI_LED_SPACING_MS = WIFI_LED_BREATH_MS * (100 - WIFI_LED_OVERLAP_PERCENT) / 100;
static_assert(WIFI_LED_BREATH_MS > 0 && WIFI_LED_SPACING_MS > 0, "呼吸时长必须大于零。");
constexpr uint32_t WIFI_LED_BREATH_SLOTS = (WIFI_LED_BREATH_MS + WIFI_LED_SPACING_MS - 1) / WIFI_LED_SPACING_MS;
static_assert(WIFI_LED_OVERLAP_PERCENT > 0 && WIFI_LED_OVERLAP_PERCENT <= 90, "重叠比例须大于零且不超过百分之九十。");

/*
 * ESP32-S3 小型开发板与步进驱动器的加速往复测试程序，无需第三方库。
 * 输出轴朝下时上电记为零点，减速比为十五，首次到正七十八度，再往复到负七十八度。
 * 传统模式和回零的默认时间分配：三成加速、四成匀速、三成减速。
 * 柔和模式使用三阶段平滑速度曲线，共用三阶段比例与最高输出轴速度。
 * 正常端点速度为零，输出轴五档速度以用户配置区为准。
 * 发送大写字符 A、B、C、D、E 分别启动对应档位，发送字符 0 受控减速回零。
 * 输出轴角度由电机累计脉冲除以减速比换算，不对电机圈数取模。
 * 传统模式中途停机先沿当前方向平滑制动，再按当前三阶段比例回零。
 * 柔和模式停机先完成当前半程至零速端点，再按S曲线返回原始零点。
 * 制动过渡段不计入随后回零段的时间比例，不能在非零速度下瞬间反向。
 * 运行中可以选档，在下一个端点零速时应用最后选定的档位。
 * 运行命令不重定义零点；仅脱机手动校准并确认时重设零点。
 * 启动前先使能驱动器并等待电流建立，回零后保持片刻再通过使能端脱机。
 * 脱机会失去保持力，外力转动或重力位移会使软件零点失准。
 * 软件位置来自脉冲计数，没有编码器反馈，不能检测或补偿失步。
 */

// ==================== 用户配置区 ====================

constexpr uint8_t STEP_PIN = 4;                // 脉冲输出引脚
constexpr uint8_t DIR_PIN = 5;                 // 方向输出引脚
constexpr uint8_t EN_PIN = 6;                  // 使能控制引脚，共阴接法接驱动器使能正端
constexpr uint8_t FORWARD_DIR_LEVEL = HIGH;    // 正转方向相反时改为 LOW
constexpr uint8_t PULSE_ACTIVE_LEVEL = HIGH;   // 共阴直连时使用高电平有效

static_assert(WIFI_LED_PIN != STEP_PIN && WIFI_LED_PIN != DIR_PIN && WIFI_LED_PIN != EN_PIN,
              "状态灯引脚不能与电机脉冲、方向或使能引脚相同。");
static_assert(WIFI_LED_ACTIVE_LEVEL == HIGH || WIFI_LED_ACTIVE_LEVEL == LOW,
              "单色状态灯的有效电平必须为高电平或低电平。");
static_assert(WIFI_LED_BLINK_MS > 0, "状态灯闪烁间隔必须大于零。");

// 当前驱动器已确认控制输入支持三点三至二十四伏，无需外接串联电阻。
// 当前采用共阴直连，输出高电平仍为三点三伏逻辑，不能通过代码改为五伏。
// 输入电压范围不能代替输入电流要求，负载电流仍需与开发板输出能力匹配。
// 如需五伏信号，必须增加适合该输入电流的电平转换电路，禁止把五伏接入开发板输出引脚。
// 当前接线已实测：开发板六号引脚高电平使能抱死，低电平脱机；更换驱动器或接线后须重新核对。
constexpr bool USE_ENB_CONTROL = true;         // 开启自动脱机；改为 false 可不控制使能端
constexpr uint8_t EN_DISABLED_LEVEL = HIGH;    // 按用户更正确认：高电平脱机，低电平使能抱死
constexpr uint32_t ENABLE_SETTLE_MS = 300;     // 使能后等待电流建立的时间，单位为毫秒
constexpr uint32_t IDLE_RELEASE_DELAY_MS = 500; // 回零后保持片刻再脱机，单位为毫秒

// 此处是电机轴每圈脉冲数，不是减速后输出轴每圈脉冲数。
// 照片拨码配合 1.8 度电机为每圈 800 脉冲；0.9 度电机应改为 1600。
constexpr uint32_t DEFAULT_PULSES_PER_REV = 800;
uint32_t PULSES_PER_REV = DEFAULT_PULSES_PER_REV; // 必须与驱动器拨码的每圈脉冲数相同
constexpr double DEFAULT_GEAR_RATIO = 15.0;
double GEAR_RATIO = DEFAULT_GEAR_RATIO;           // 电机十五圈对应输出轴一圈
constexpr double OUTPUT_A_RPM = 25.0;          // 第一档输出轴最高转速
constexpr double OUTPUT_B_RPM = 30.0;          // 第二档输出轴最高转速
constexpr double OUTPUT_C_RPM = 35.0;          // 第三档输出轴最高转速
constexpr double OUTPUT_D_RPM = 40.0;          // 第四档输出轴最高转速
constexpr double OUTPUT_E_RPM = 45.0;          // 第五档输出轴最高转速
constexpr double OUTPUT_MAX_RPM = 100.0;       // 自定义输出轴速度上限，五个预设档位保持不变
constexpr double MAX_RPM = OUTPUT_MAX_RPM * DEFAULT_GEAR_RATIO; // 自动换算电机轴最高转速
constexpr double DEFAULT_SWING_ANGLE_DEG = 78.0;
double SWING_ANGLE_DEG = DEFAULT_SWING_ANGLE_DEG;       // 输出轴相对朝下零点的单侧最大角度
constexpr double DEFAULT_RAMP_STEP_DEG = 5.0; // 每次换向增加的单侧角度，范围一至十度
constexpr double RAMP_START_ANGLE_DEG = 30.0; // 递增模式首次向左摆动的角度
bool rampEnabled = false;                    // 上电和复位默认关闭递增
double rampStepDeg = DEFAULT_RAMP_STEP_DEG;
double currentSwingAmplitude = DEFAULT_SWING_ANGLE_DEG;
// 柔和模式保存设定周期和保护参数，最高速度统一使用所选输出轴速度，旧客户端不传新参数时保持原设置。
constexpr double DEFAULT_GENTLE_PERIOD = 1.00;
constexpr double DEFAULT_GENTLE_FADE = 10.0; // 仅兼容旧协议，不再按渐强时间计算幅度
constexpr double DEFAULT_GENTLE_START = 20.0;
constexpr double DEFAULT_GENTLE_RPM = 35.0;
constexpr double DEFAULT_GENTLE_ACCEL = 1000.0;
constexpr double DEFAULT_GENTLE_JERK = 100000.0;
constexpr double DEFAULT_GENTLE_RETURN = 1.0;
bool gentleEnabled = false;
double gentlePeriod = DEFAULT_GENTLE_PERIOD, gentleFade = DEFAULT_GENTLE_FADE;
double gentleStart = DEFAULT_GENTLE_START, gentleRpm = DEFAULT_GENTLE_RPM;
double gentleAccel = DEFAULT_GENTLE_ACCEL, gentleJerk = DEFAULT_GENTLE_JERK, gentleReturn = DEFAULT_GENTLE_RETURN;
bool gentleSegment = false, gentleFinishRequested = false;
double gentleElapsed = 0.0, gentlePlannedTime = 0.0, gentleEffectivePeriod = 1.0;
bool rampRestartPending = false;             // 运行中开启递增后，下一目标先采用起始幅度
constexpr double DEFAULT_ACCEL_RATIO = 0.30;  // 上电默认加速时间占比
constexpr double DEFAULT_CRUISE_RATIO = 0.40; // 上电默认匀速时间占比
constexpr double DEFAULT_DECEL_RATIO = 0.30;  // 上电默认减速时间占比
double ACCEL_TIME_RATIO = DEFAULT_ACCEL_RATIO; // 当前生效的时间比例，只由电机任务修改
double CRUISE_TIME_RATIO = DEFAULT_CRUISE_RATIO;
double DECEL_TIME_RATIO = DEFAULT_DECEL_RATIO;
constexpr double STOP_DECEL_RPM_PER_SECOND = 45.0; // 输出轴制动减速度下限，实际还需满足摆角限制
constexpr uint32_t PULSE_WIDTH_US = 10;        // 有效脉冲宽度，单位为微秒
constexpr uint32_t DIR_HOLD_US = 10;           // 脉冲结束后的方向保持时间
constexpr uint32_t DIR_SETUP_US = 10;          // 方向切换后的建立时间

// ==================== 自动计算区 ====================

constexpr uint8_t PULSE_IDLE_LEVEL = PULSE_ACTIVE_LEVEL == HIGH ? LOW : HIGH;
constexpr double MAX_PULSES_PER_SECOND = DEFAULT_PULSES_PER_REV * MAX_RPM / 60.0;
double STOP_DECEL_PULSES_PER_SECOND2 =
    PULSES_PER_REV * GEAR_RATIO * STOP_DECEL_RPM_PER_SECOND / 60.0;
int32_t AMPLITUDE_STEPS =
    static_cast<int32_t>(PULSES_PER_REV * GEAR_RATIO * SWING_ANGLE_DEG / 360.0);

// 端点脉冲数向下取整，保证量化后的指令角度不超过单侧限位。
static_assert(DEFAULT_GEAR_RATIO > 0.0 && DEFAULT_SWING_ANGLE_DEG >= 20.0 && DEFAULT_SWING_ANGLE_DEG <= 90.0,
              "减速比必须为正，单侧摆角必须大于零且小于一百八十度。");

static_assert(DEFAULT_PULSES_PER_REV > 0 && MAX_RPM > 0.0,
              "每圈脉冲数和最高转速必须大于零。");
static_assert(OUTPUT_A_RPM > 0.0 && OUTPUT_A_RPM < OUTPUT_B_RPM &&
                  OUTPUT_B_RPM < OUTPUT_C_RPM && OUTPUT_C_RPM < OUTPUT_D_RPM &&
                  OUTPUT_D_RPM < OUTPUT_E_RPM,
              "五档输出轴转速必须为正且逐档递增。");
static_assert(STOP_DECEL_RPM_PER_SECOND > 0.0, "停机减速度必须大于零。");
static_assert(DEFAULT_ACCEL_RATIO > 0.0 && DEFAULT_CRUISE_RATIO >= 0.0 &&
                  DEFAULT_DECEL_RATIO > 0.0,
              "加减速时间占比必须大于零，匀速时间占比不能为负。");
static_assert(DEFAULT_ACCEL_RATIO + DEFAULT_CRUISE_RATIO + DEFAULT_DECEL_RATIO > 0.999999 &&
                  DEFAULT_ACCEL_RATIO + DEFAULT_CRUISE_RATIO + DEFAULT_DECEL_RATIO < 1.000001,
              "三段时间占比之和必须为一。");
static_assert(STEP_PIN != DIR_PIN, "脉冲引脚和方向引脚不能相同。");
static_assert(!USE_ENB_CONTROL || (EN_PIN != STEP_PIN && EN_PIN != DIR_PIN),
              "使能引脚不能与脉冲或方向引脚相同。");
static_assert(EN_DISABLED_LEVEL == HIGH || EN_DISABLED_LEVEL == LOW,
              "脱机电平只能设置为高电平或低电平。");
static_assert(DEFAULT_PULSES_PER_REV * DEFAULT_GEAR_RATIO * DEFAULT_SWING_ANGLE_DEG / 360.0 > 0 &&
              DEFAULT_PULSES_PER_REV * DEFAULT_GEAR_RATIO * DEFAULT_SWING_ANGLE_DEG / 360.0 < 1000000000L,
              "端点脉冲数必须为正，且不能超出当前位置计数范围。");
// 方向保持和建立时间只在换向时使用，不能重复计入每个同向脉冲的周期。
static_assert(1000000.0 / MAX_PULSES_PER_SECOND > PULSE_WIDTH_US + 20,
              "最高速度过高，无法满足当前软件脉冲时序。");

// ==================== 运行状态区 ====================

enum class MotionState : uint8_t {
  Idle,                                       // 已停止，开启使能控制时已发出脱机指令
  Waking,                                     // 已使能，等待电流建立，尚不发脉冲
  Swing,                                      // 正常往复
  Braking,                                    // 收到回零命令后，先沿当前方向制动
  Returning,                                  // 加速回零，并在零点前减速
  Settling,                                   // 已回到零点，短暂保持后再脱机
  Positioning,                                // 指定角度运动
  TimedRotate                                 // 定时单向旋转
};

// 网络任务仅收发指令和状态副本，不能直接修改电机曲线或脉冲计数。
struct ControlCommand {
  uint8_t operation;                          // 设置、摇摆、回零、角度、旋转、脱机、校零、减速比
  double rpm;
  double accel;
  double cruise;
  double decel;
  double angle;
  double duration;
  double gearRatio;
  bool hasSwingSettings;                      // 旧客户端未携带新参数时保持设备现有设置
  double swingAngle;
  bool rampEnabled;
  double rampStep;
  bool hasPulseSettings;
  uint32_t pulsesPerRev;
  bool hasGentleSettings;
  bool gentleEnabled;
  double gentlePeriod, gentleFade, gentleStart, gentleRpm, gentleAccel, gentleJerk, gentleReturn;
  int8_t direction;
  uint32_t sleepAfterSeconds;                 // 联网脱机待机时间，零表示禁用
  uint32_t id;
};
struct DeviceSnapshot {
  uint32_t pulsesPerRev;
  bool sleeping;
  uint32_t sleepAfterSeconds;
  uint32_t idleSeconds;
  bool watchdogReady;
  bool powerReady;
  uint8_t state;
  bool driverEnabled;
  bool otaReady;
  bool networkIdleReady;                    // 与启动锁同步，允许零点失效时仍联网重连。
  double rpm;
  double commandRpm;
  double angle;
  double gearRatio;
  double maxRpm;
  double targetAngle;
  double swingAngle;
  bool rampEnabled;
  double rampStep;
  double currentSwingAmplitude;
  bool gentleEnabled;
  double gentlePeriod, gentleFade, gentleStart, gentleRpm, gentleAccel, gentleJerk, gentleReturn;
  double gentleElapsed, segmentSeconds, gentleEffectivePeriod;
  double remainingSeconds;
  bool zeroValid;
  bool resetPending;
  double accel;
  double cruise;
  double decel;
  bool pending;
  double pendingRpm;
  double pendingAccel;
  double pendingCruise;
  double pendingDecel;
  double pendingSwingAngle;
  bool pendingRampEnabled;
  double pendingRampStep;
  uint32_t lastCommandId;
  char commandError[100];
};
WebServer controlServer(80);
#include "DeviceEventLog.h"
QueueHandle_t controlQueue = nullptr;
QueueHandle_t emergencyQueue = nullptr;       // 独立急停队列，优先于回零和全部运动指令
QueueHandle_t stopQueue = nullptr;            // 独立停止队列，优先于参数和启动请求
portMUX_TYPE networkMux = portMUX_INITIALIZER_UNLOCKED;
DeviceSnapshot publishedStatus = {};
bool networkReservation = false;              // 更新服务临时占用停止状态，禁止同时启动
bool pendingRatios = false;
bool pendingSwingSettings = false;
ControlCommand pendingSwingCommand = {};
double pendingAccelRatio = DEFAULT_ACCEL_RATIO;
double pendingCruiseRatio = DEFAULT_CRUISE_RATIO;
double pendingDecelRatio = DEFAULT_DECEL_RATIO;
uint32_t lastNetworkCommandId = 0;
char lastNetworkCommandError[100] = "";

// 延迟命令只在速度归零后执行，保证三个模式互斥。
ControlCommand deferredCommand = {};
uint8_t deferredOperation = 0;
bool zeroValid = true;
bool resetAfterReturn = false;
MotionState wakingState = MotionState::Swing;
int64_t wakingTarget = 0;
double requestedDuration = 0.0;
double maxOutputRpm() {
  return fmin(OUTPUT_MAX_RPM, floor(20000.0 * 60.0 / (PULSES_PER_REV * GEAR_RATIO) * 10.0) / 10.0);
}
bool profileMotion(MotionState state) {
  return state == MotionState::Swing || state == MotionState::Returning ||
         state == MotionState::Positioning || state == MotionState::TimedRotate;
}
void dispatchDeferred();
void startCommand(const ControlCommand& command);
void applySpeed(double outputRpm);
void requestReturnToZero();
MotionState motionState = MotionState::Idle;   // 上电默认停止
double selectedOutputRpm = OUTPUT_C_RPM;       // 当前选定的输出轴档位
double pendingOutputRpm = 0.0;                // 等待下一个零速端点应用的档位，零表示无请求
double selectedPulseRate = PULSES_PER_REV * GEAR_RATIO * OUTPUT_C_RPM / 60.0;
bool driverEnabled = false;                   // 软件记录的使能指令，不代表有硬件状态反馈
bool otaInProgress = false;                   // 更新期间禁止启动电机
bool networkConfigured = false;              // 无线参数和分区检查是否通过
bool otaStarted = false;                     // 无线更新服务是否已启动
bool wifiAttempted = false;                  // 是否已经尝试过连接路由器
bool wifiWasConnected = false;               // 用于限制连接状态提示次数
uint32_t wifiLastAttemptMs = 0;
// 以下灯效状态仅由独立灯光任务更新；启动阶段先初始化一次。
bool wifiIndicatorOn = false;
uint8_t wifiIndicatorMode = 255;
uint32_t wifiIndicatorChangedMs = 0;
uint32_t wifiBreathStartedMs = 0;
uint32_t wifiBreathFrameMs = 0;
uint8_t wifiBreathColor = 0, wifiBreathPreviousColor = 255;
uint8_t wifiBreathColors[WIFI_LED_BREATH_SLOTS]; // 保存尚未结束的各段颜色
bool wifiIndicatorColorValid = false;
uint8_t wifiIndicatorRed = 0, wifiIndicatorGreen = 0, wifiIndicatorBlue = 0;
uint64_t enableReadyUs = 0;                    // 使能等待结束时刻
uint64_t releaseDueUs = 0;                     // 回零后允许脱机的时刻
int64_t positionSteps = 0;                     // 从上电零点开始的多圈指令位移，整圈也保留
int64_t targetSteps = AMPLITUDE_STEPS;          // 当前一段的累计脉冲目标
int8_t travelDirection = 1;                    // 正向为 1，反向为 -1
uint32_t segmentSteps = 0;                     // 当前一段需要输出的脉冲总数
uint32_t completedSteps = 0;                   // 当前一段已经输出的脉冲数
double swingTotalTimeS = 0.0;                  // 正常一段的总时间
double swingAccelerationTimeS = 0.0;           // 正常一段的加速时间
double swingDecelerationTimeS = 0.0;           // 正常一段的减速时间
double swingAccelerationDistance = 0.0;        // 正常一段的加速距离
double swingDecelerationDistance = 0.0;        // 正常一段的减速距离
double swingAcceleration = 0.0;                // 正常加速度，单位为脉冲每秒平方
double swingDeceleration = 0.0;                // 正常减速度，单位为脉冲每秒平方
double segmentPeakSpeed = 0.0;                // 当前三段曲线的峰值速度
double brakeStartSpeed = 0.0;                  // 制动开始时的指令速度，单位为脉冲每秒
double brakeDeceleration = 0.0;                // 当前制动段的减速度
uint64_t previousPlannedOffsetUs = 0;          // 上一个脉冲在理论曲线中的时刻
uint64_t nextPulseDueUs = 0;                   // 下一脉冲的实际计划时刻
uint64_t minPulseIntervalUs = 0;               // 最高转速对应的最小脉冲间隔
uint64_t lastPulseStartUs = 0;                 // 上一个实际脉冲的起始时刻

// 使用芯片内置的微秒计时，避免长时间运行时的短周期计数回绕问题。
uint64_t timeUs() {
  return static_cast<uint64_t>(esp_timer_get_time());
}

#include "DeviceSafetyPower.h"

// 设置使能指令；关闭使能控制时不触碰使能引脚，保持原有接线方式。
void setDriverEnabled(bool enable) {
  if (!USE_ENB_CONTROL) {
    driverEnabled = true;
    return;
  }

  const uint8_t enabledLevel = EN_DISABLED_LEVEL == HIGH ? LOW : HIGH;
  if (enable && !driverEnabled) {
    digitalWrite(EN_PIN, enabledLevel);
    // 从实际使能输出之后计时；重复目标、切换状态不能缩短或重启这个期限。
    enableReadyUs = timeUs() + static_cast<uint64_t>(ENABLE_SETTLE_MS) * 1000;
  } else if (!enable) {
    digitalWrite(EN_PIN, EN_DISABLED_LEVEL);
    enableReadyUs = 0;
  }
  driverEnabled = enable;
}

// 三阶段柔和速度曲线：加减速段使用三次平滑速度，百分比指每半程的时间。
double gentleShape(double u) {
  u=fmin(1.0,fmax(0.0,u));
  const double a=ACCEL_TIME_RATIO,d=DECEL_TIME_RATIO,area=1.0-0.5*(a+d);
  if (a>0.0 && u<a) { const double x=u/a;return a*(x*x*x-0.5*x*x*x*x)/area; }
  if (d>0.0 && u>1.0-d) { const double x=(1.0-u)/d;return 1.0-d*(x*x*x-0.5*x*x*x*x)/area; }
  return (u-0.5*a)/area;
}
double gentleShapeSpeed(double u) {
  u=fmin(1.0,fmax(0.0,u));
  const double a=ACCEL_TIME_RATIO,d=DECEL_TIME_RATIO,area=1.0-0.5*(a+d);
  if (a>0.0 && u<a) { const double x=u/a;return x*x*(3.0-2.0*x)/area; }
  if (d>0.0 && u>1.0-d) { const double x=(1.0-u)/d;return x*x*(3.0-2.0*x)/area; }
  return 1.0/area;
}
double gentleRampInverse(double fraction) {
  if (fraction<=0.0) return 0.0;
  if (fraction>=0.5) return 1.0;
  double lo=0.0,hi=1.0,x=pow(fraction,1.0/3.0);
  for (int i=0;i<18;++i) {
    const double error=x*x*x-0.5*x*x*x*x-fraction;
    if (fabs(error)<1e-13) break;
    if (error>0.0) hi=x;else lo=x;
    const double derivative=x*x*(3.0-2.0*x);
    double next=derivative>1e-18 ? x-error/derivative : (lo+hi)*0.5;
    if (next<=lo || next>=hi) next=(lo+hi)*0.5;
    x=next;
  }
  return x;
}
double gentleInverse(double fraction) {
  if (fraction<=0.0) return 0.0;
  if (fraction>=1.0) return 1.0;
  const double a=ACCEL_TIME_RATIO,d=DECEL_TIME_RATIO,area=1.0-0.5*(a+d);
  if (a>0.0 && fraction<0.5*a/area) return a*gentleRampInverse(fraction*area/a);
  if (d>0.0 && fraction>1.0-0.5*d/area) return 1.0-d*gentleRampInverse((1.0-fraction)*area/d);
  return fraction*area+0.5*a;
}
// 起幅为零时，第一次实际左摆使用一个增量，避免无意义的零脉冲等待。
double gentleFirstAmplitude() {
  return fmin(SWING_ANGLE_DEG,gentleStart>0.0 ? gentleStart : rampStepDeg);
}
// 使用统一的输出轴最高速度，旧客户端携带的一百转独立上限不能绕过限速。
double gentleRequiredTime(double degrees) {
  const double area=1.0-0.5*(ACCEL_TIME_RATIO+DECEL_TIME_RATIO);
  const double rpm=fmin(selectedOutputRpm,maxOutputRpm());
  double seconds=degrees/(rpm*6.0*area);
  if (ACCEL_TIME_RATIO>0.0) {
    seconds=fmax(seconds,sqrt(1.5*degrees/(area*ACCEL_TIME_RATIO*gentleAccel)));
    seconds=fmax(seconds,pow(6.0*degrees/(area*ACCEL_TIME_RATIO*ACCEL_TIME_RATIO*gentleJerk),1.0/3.0));
  }
  if (DECEL_TIME_RATIO>0.0) {
    seconds=fmax(seconds,sqrt(1.5*degrees/(area*DECEL_TIME_RATIO*gentleAccel)));
    seconds=fmax(seconds,pow(6.0*degrees/(area*DECEL_TIME_RATIO*DECEL_TIME_RATIO*gentleJerk),1.0/3.0));
  }
  return seconds;
}
// 按最大摆幅预留完整周期，让小幅到大幅保持相同节拍；限速优先于目标周期。
double gentleCycleTime() {
  const double seconds=fmax(gentlePeriod,fmax(2.0*gentleRequiredTime(2.0*SWING_ANGLE_DEG),4.0*gentleRequiredTime(gentleFirstAmplitude())));
  return ceil(seconds*100.0-1e-9)/100.0;
}
bool validGentleSettings(const ControlCommand& c) {
  if (!(c.hasGentleSettings ? c.gentleEnabled : gentleEnabled)) return true;
  const double period=c.hasGentleSettings ? c.gentlePeriod : gentlePeriod;
  const double start=c.hasGentleSettings ? c.gentleStart : gentleStart;
  const double accel=c.hasGentleSettings ? c.gentleAccel : gentleAccel;
  const double jerk=c.hasGentleSettings ? c.gentleJerk : gentleJerk;
  const double back=c.hasGentleSettings ? c.gentleReturn : gentleReturn;
  const double angle=c.hasSwingSettings ? c.swingAngle : SWING_ANGLE_DEG;
  return isfinite(period) && isfinite(start) && isfinite(accel) && isfinite(jerk) && isfinite(back) &&
      period>=0.1 && period<=5.0 && start>=0.0 && start<=angle && accel>=1.0 && accel<=100000.0 &&
      jerk>=1.0 && jerk<=1000000.0 && back>=0.1 && back<=10.0;
}

void applyGentleSettings(const ControlCommand& c) {
  if (!c.hasGentleSettings) return;
  gentleEnabled=c.gentleEnabled;gentlePeriod=c.gentlePeriod;gentleFade=c.gentleFade;
  gentleStart=c.gentleStart;gentleRpm=selectedOutputRpm;gentleAccel=c.gentleAccel;gentleJerk=c.gentleJerk;gentleReturn=c.gentleReturn;
}

// 计算第几个脉冲应当在本段开始后的什么时刻输出。
uint64_t plannedPulseOffsetUs(uint32_t pulseNumber) {
  double seconds = 0.0;
  if (gentleSegment) {
    if (segmentSteps == 0) return static_cast<uint64_t>(swingTotalTimeS*1000000.0);
    return static_cast<uint64_t>(gentleInverse(static_cast<double>(pulseNumber)/segmentSteps)*swingTotalTimeS*1000000.0+0.5);
  }

  if (profileMotion(motionState)) {
    if (swingAccelerationTimeS > 0.0 && pulseNumber <= swingAccelerationDistance) {
      seconds = sqrt(2.0 * pulseNumber / swingAcceleration);
    } else if (pulseNumber <= segmentSteps - swingDecelerationDistance) {
      seconds = swingAccelerationTimeS +
                (pulseNumber - swingAccelerationDistance) / segmentPeakSpeed;
    } else {
      // 行程的最后百分之四十时间减速，端点指令速度降至零。
      seconds = swingTotalTimeS -
                sqrt(2.0 * (segmentSteps - pulseNumber) / swingDeceleration);
    }
  } else if (motionState == MotionState::Braking) {
    // 对匀减速位置公式反解时间，使用平均速度形式减小数值相消误差。
    const double speed = pulseNumber == segmentSteps ? 0.0 :
        sqrt(fmax(0.0, brakeStartSpeed * brakeStartSpeed -
                           2.0 * brakeDeceleration * pulseNumber));
    seconds = 2.0 * pulseNumber / (brakeStartSpeed + speed);
  }

  return static_cast<uint64_t>(seconds * 1000000.0 + 0.5);
}

// 按当前运动状态规划下一段；调用前必须设置状态，且目标不能等于当前位置。
void configureSegment(int64_t destination, bool continuePulseTiming) {
  targetSteps = destination;
  const int64_t distance = static_cast<int64_t>(targetSteps) - positionSteps;
  travelDirection = distance > 0 ? 1 : -1;
  segmentSteps = static_cast<uint32_t>(distance > 0 ? distance : -distance);
  completedSteps = 0;

  gentleSegment = gentleEnabled && (motionState == MotionState::Swing || gentleFinishRequested);
  if (gentleSegment) {
    const double degrees=segmentSteps*360.0/(PULSES_PER_REV*GEAR_RATIO);
    swingTotalTimeS=motionState == MotionState::Swing ? gentlePlannedTime : fmax(gentleReturn,gentleRequiredTime(degrees));
    segmentPeakSpeed=segmentSteps/(swingTotalTimeS*(1.0-0.5*(ACCEL_TIME_RATIO+DECEL_TIME_RATIO)));
    swingAcceleration=ACCEL_TIME_RATIO>0.0 ? 1.5*segmentPeakSpeed/(swingTotalTimeS*ACCEL_TIME_RATIO) : 0.0;
    swingDeceleration=swingAcceleration;
    minPulseIntervalUs=static_cast<uint64_t>(ceil(1000000.0/selectedPulseRate));
  } else if (profileMotion(motionState)) {
    // 曲线面积等于路程，往复和回零均采用相同的四二四时间比例。
    const double areaRatio = 0.5 * ACCEL_TIME_RATIO + CRUISE_TIME_RATIO +
                             0.5 * DECEL_TIME_RATIO;
    segmentPeakSpeed = selectedPulseRate;
    if (motionState == MotionState::Returning || motionState == MotionState::Positioning) {
      // 短距离回零降低峰值，加减速度不超过首次从零点到端点的曲线。
      segmentPeakSpeed = fmin(selectedPulseRate,
          selectedPulseRate * sqrt(static_cast<double>(segmentSteps) / AMPLITUDE_STEPS));
    }
    if (motionState == MotionState::TimedRotate) {
      // 持续时间包括加速、匀速和减速；整数脉冲量化后只降低峰值。
      segmentPeakSpeed = segmentSteps / (requestedDuration * areaRatio);
    }
    swingTotalTimeS = segmentSteps / (segmentPeakSpeed * areaRatio);
    swingAccelerationTimeS = swingTotalTimeS * ACCEL_TIME_RATIO;
    swingDecelerationTimeS = swingTotalTimeS * DECEL_TIME_RATIO;
    swingAccelerationDistance = 0.5 * segmentPeakSpeed * swingAccelerationTimeS;
    swingDecelerationDistance = 0.5 * segmentPeakSpeed * swingDecelerationTimeS;
    swingAcceleration = swingAccelerationTimeS > 0.0 ? segmentPeakSpeed / swingAccelerationTimeS : 0.0;
    swingDeceleration = swingDecelerationTimeS > 0.0 ? segmentPeakSpeed / swingDecelerationTimeS : 0.0;
  }

  // 从静止换向时保持旧方向并留出建立时间；运动中重规划保持原方向。
  if (!continuePulseTiming) delayMicroseconds(DIR_HOLD_US);
  const uint8_t reverseLevel = FORWARD_DIR_LEVEL == HIGH ? LOW : HIGH;
  digitalWrite(DIR_PIN, travelDirection > 0 ? FORWARD_DIR_LEVEL : reverseLevel);

  previousPlannedOffsetUs = plannedPulseOffsetUs(1);
  const uint64_t now = timeUs();
  const uint64_t base = continuePulseTiming ? lastPulseStartUs : now + DIR_SETUP_US;
  nextPulseDueUs = base + (previousPlannedOffsetUs < minPulseIntervalUs ? minPulseIntervalUs : previousPlannedOffsetUs);
  if (nextPulseDueUs < now + DIR_SETUP_US) nextPulseDueUs = now + DIR_SETUP_US;
}

// 实际指令脉冲走回上电零点后才停止，不用取模或强制清零掩盖位置误差。
// 仅在实际回到原始零点后恢复默认参数，不通过清零脉冲掩盖位移。
// 减速比与摆角变更后重新计算换算关系，不能改写累计位置来冒充回零。
void updateDriveGeometry() {
  AMPLITUDE_STEPS = static_cast<int32_t>(floor(PULSES_PER_REV * GEAR_RATIO * SWING_ANGLE_DEG / 360.0));
  STOP_DECEL_PULSES_PER_SECOND2 = PULSES_PER_REV * GEAR_RATIO * STOP_DECEL_RPM_PER_SECOND / 60.0;
}

void applySwingSettings(const ControlCommand& command) {
  applyGentleSettings(command);
  if (!command.hasSwingSettings) return;
  const bool newlyEnabled = command.rampEnabled && !rampEnabled;
  SWING_ANGLE_DEG = command.swingAngle;
  rampEnabled = command.rampEnabled;
  rampStepDeg = command.rampStep;
  updateDriveGeometry();
  if (!rampEnabled) {
    currentSwingAmplitude = SWING_ANGLE_DEG;
    rampRestartPending = false;
  } else if (newlyEnabled) {
    currentSwingAmplitude = fmin(RAMP_START_ANGLE_DEG, SWING_ANGLE_DEG);
    rampRestartPending = true;
  } else {
    currentSwingAmplitude = fmin(currentSwingAmplitude, SWING_ANGLE_DEG);
  }
}

// 每次端点换向只增加一次；最后不足完整增量时直接补到上限，随后保持上限。
void configureNextSwingSegment() {
  if (gentleEnabled) {
    gentlePlannedTime=gentleEffectivePeriod*0.5;
    gentleElapsed+=gentlePlannedTime;
    currentSwingAmplitude=fmin(SWING_ANGLE_DEG,currentSwingAmplitude+rampStepDeg);
    const int64_t pulses=static_cast<int64_t>(floor(PULSES_PER_REV*GEAR_RATIO*currentSwingAmplitude/360.0));
    const int64_t destination=travelDirection>0 ? -pulses : pulses;
    configureSegment(destination,false);return;
  }
  if (!rampEnabled) currentSwingAmplitude = SWING_ANGLE_DEG;
  else if (rampRestartPending) rampRestartPending = false;
  else currentSwingAmplitude = fmin(SWING_ANGLE_DEG, currentSwingAmplitude + rampStepDeg);
  const int64_t pulses = static_cast<int64_t>(floor(PULSES_PER_REV * GEAR_RATIO * currentSwingAmplitude / 360.0));
  const int64_t destination = positionSteps > 0 ? -pulses : pulses;
  configureSegment(destination, false);
}

void restoreDefaults() {
  sleepAfterSeconds = DEFAULT_SLEEP_AFTER_SECONDS;
  idleTracking = false;
  // 必须在当前减速比对应的累计脉冲真正回零后再恢复换算关系。
  PULSES_PER_REV=DEFAULT_PULSES_PER_REV;
  gentleEnabled=false;gentleFinishRequested=false;gentleSegment=false;
  gentlePeriod=DEFAULT_GENTLE_PERIOD;gentleFade=DEFAULT_GENTLE_FADE;gentleStart=DEFAULT_GENTLE_START;
  gentleRpm=DEFAULT_GENTLE_RPM;gentleAccel=DEFAULT_GENTLE_ACCEL;gentleJerk=DEFAULT_GENTLE_JERK;gentleReturn=DEFAULT_GENTLE_RETURN;
  GEAR_RATIO = DEFAULT_GEAR_RATIO;
  SWING_ANGLE_DEG = DEFAULT_SWING_ANGLE_DEG;
  rampEnabled = false;
  rampStepDeg = DEFAULT_RAMP_STEP_DEG;
  currentSwingAmplitude = DEFAULT_SWING_ANGLE_DEG;
  rampRestartPending = false;
  pendingSwingSettings = false;
  updateDriveGeometry();
  ACCEL_TIME_RATIO = DEFAULT_ACCEL_RATIO;
  CRUISE_TIME_RATIO = DEFAULT_CRUISE_RATIO;
  DECEL_TIME_RATIO = DEFAULT_DECEL_RATIO;
  applySpeed(fmin(OUTPUT_C_RPM, maxOutputRpm()));
  resetAfterReturn = false;
}

void finishReturnToZero() {
  digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);
  if (positionSteps != 0 || targetSteps != 0) {
    // 回零异常时保留当前使能指令，不因错误状态主动取消保持力。
    motionState = MotionState::Idle;
    queueDeviceLog(DeviceLogInfo, "回零状态异常：未到达上电原始零点，请检查。");
    return;
  }

  gentleFinishRequested=false;gentleSegment=false;
  if (resetAfterReturn) restoreDefaults();
  if (deferredOperation == 2) {
    motionState = MotionState::Idle;
    dispatchDeferred();
    return;
  }
  if (!USE_ENB_CONTROL || !driverEnabled) {
    motionState = MotionState::Idle;
    queueDeviceLog(DeviceLogInfo, USE_ENB_CONTROL ? "已在零点，脱机指令保持有效。" :
                                    "已回到零点，未开启自动脱机。");
    return;
  }

  // 只有真实指令位置为零才安排脱机，等待期间不再输出运动脉冲。
  releaseDueUs = timeUs() + static_cast<uint64_t>(IDLE_RELEASE_DELAY_MS) * 1000;
  motionState = MotionState::Settling;
  queueDeviceLog(DeviceLogInfo, "已回到原始零点，短暂保持后自动脱机。");
}

// 制动完成后，从静止状态规划回零；不会重新定义零点。
void beginReturnToZero() {
  const int64_t zeroTarget = 0;
  if (positionSteps == zeroTarget) {
    targetSteps = zeroTarget;
    finishReturnToZero();
    return;
  }

  motionState = MotionState::Returning;
  configureSegment(zeroTarget, false);
}

// 更新档位及脉冲限速，只能在静止或启动等待期间调用。
void applySpeed(double outputRpm) {
  selectedOutputRpm = fmin(maxOutputRpm(),fmax(1.0,outputRpm));
  gentleRpm=selectedOutputRpm;
  selectedPulseRate = PULSES_PER_REV * GEAR_RATIO * selectedOutputRpm / 60.0;
  minPulseIntervalUs = static_cast<uint64_t>(ceil(1000000.0 / selectedPulseRate));
  if (gentleEnabled) gentleEffectivePeriod=gentleCycleTime();
}

// 当前速度由已经输出的脉冲位置推算，不对延迟脉冲进行密集补发。
double currentPulseRate() {
  if (gentleSegment && profileMotion(motionState)) {
    if (segmentSteps == 0) return 0.0;
    const double u=gentleInverse(static_cast<double>(completedSteps)/segmentSteps);
    return fmin(selectedPulseRate,segmentSteps/swingTotalTimeS*gentleShapeSpeed(u));
  }
  if (profileMotion(motionState)) {
    if (swingAccelerationTimeS > 0.0 && completedSteps <= swingAccelerationDistance)
      return sqrt(2.0 * swingAcceleration * completedSteps);
    if (completedSteps <= segmentSteps - swingDecelerationDistance) return segmentPeakSpeed;
    return sqrt(fmax(0.0, 2.0 * swingDeceleration * (segmentSteps - completedSteps)));
  }
  if (motionState == MotionState::Braking)
    return sqrt(fmax(0.0, brakeStartSpeed * brakeStartSpeed - 2.0 * brakeDeceleration * completedSteps));
  return 0.0;
}

// 静止后执行下一个模式，自动摇摆必须先返回原始多圈零点。
void dispatchDeferred() {
  if (deferredOperation == 2 && positionSteps != 0) {
    beginReturnToZero();
    return;
  }
  if (!deferredOperation) { beginReturnToZero(); return; }
  const ControlCommand command = deferredCommand;
  const uint8_t operation = deferredOperation;
  deferredOperation = 0;
  ACCEL_TIME_RATIO = command.accel;
  CRUISE_TIME_RATIO = command.cruise;
  DECEL_TIME_RATIO = command.decel;
  applySpeed(command.rpm);
  requestedDuration = command.duration;
  if (operation == 2) {
    applySwingSettings(command);
    gentleFinishRequested=false;gentleEffectivePeriod=gentleCycleTime();
    gentleElapsed=gentleEffectivePeriod*0.25;gentlePlannedTime=gentleElapsed;
    currentSwingAmplitude = gentleEnabled ? gentleFirstAmplitude() : rampEnabled ? fmin(RAMP_START_ANGLE_DEG, SWING_ANGLE_DEG) : SWING_ANGLE_DEG;
    rampRestartPending = false;
    wakingState = MotionState::Swing;
    const int64_t firstTarget = static_cast<int64_t>(floor(PULSES_PER_REV * GEAR_RATIO * currentSwingAmplitude / 360.0));
    wakingTarget = (gentleEnabled || rampEnabled) ? -firstTarget : firstTarget;
  } else if (operation == 4) {
    gentleFinishRequested=false;
    wakingState = MotionState::Positioning;
    wakingTarget = llround(command.angle * PULSES_PER_REV * GEAR_RATIO / 360.0);
  } else {
    gentleFinishRequested=false;
    wakingState = MotionState::TimedRotate;
    const double area = 0.5 * ACCEL_TIME_RATIO + CRUISE_TIME_RATIO + 0.5 * DECEL_TIME_RATIO;
    const int64_t pulses = static_cast<int64_t>(floor(selectedPulseRate * command.duration * area));
    if (pulses < 1) {
      motionState = MotionState::Idle;
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "时间与速度过小，不足一个脉冲，请增大设置。");
      return;
    }
    wakingTarget = positionSteps + command.direction * pulses;
  }
  // 限制累计软件位置，保证多次长时间旋转后回零段也不会溢出单段计数。
  if (wakingTarget > 1000000000LL || wakingTarget < -1000000000LL) {
    motionState = MotionState::Idle;
    snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "累计行程超出计数范围，请先回零。");
    return;
  }
  if (wakingTarget == positionSteps && !(operation == 2 && gentleEnabled)) { motionState = MotionState::Idle; targetSteps = positionSteps; return; }
  // 使能建立期限由真实使能切换维护，与运动状态解耦；连续拖动只更新目标。
  setDriverEnabled(true);
  motionState = MotionState::Waking;
}

// 先在当前行程内制动至零，再执行延迟命令；不在非零速度下改变方向。
void brakeForTransition() {
  pendingOutputRpm = 0.0;
  pendingRatios = false;
  pendingSwingSettings = false;
  if (gentleSegment && motionState == MotionState::Swing) { gentleFinishRequested=true;return; }
  if (motionState == MotionState::Braking) return;
  if (!profileMotion(motionState)) { dispatchDeferred(); return; }
  brakeStartSpeed = currentPulseRate();
  if (completedSteps == 0 || brakeStartSpeed <= 0.0) { dispatchDeferred(); return; }
  const uint32_t available = segmentSteps - completedSteps;
  if (!available) { dispatchDeferred(); return; }
  const double deceleration = fmax(STOP_DECEL_PULSES_PER_SECOND2, swingDeceleration);
  const uint32_t steps = static_cast<uint32_t>(fmin(available,
      fmax(1.0, ceil(brakeStartSpeed * brakeStartSpeed / (2.0 * deceleration)))));
  brakeDeceleration = brakeStartSpeed * brakeStartSpeed / (2.0 * steps);
  const int64_t target = positionSteps + travelDirection * static_cast<int64_t>(steps);
  motionState = MotionState::Braking;
  configureSegment(target, true);
}

void startCommand(const ControlCommand& command) {
  if (!motionSafetyReady()) return;
  portENTER_CRITICAL(&networkMux);
  const bool reserved = networkReservation;
  if (!reserved) { publishedStatus.otaReady = false; publishedStatus.networkIdleReady = false; }
  portEXIT_CRITICAL(&networkMux);
  if (reserved || otaInProgress || !zeroValid) return;
  resetAfterReturn = false;
  deferredCommand = command;
  deferredOperation = command.operation;
  brakeForTransition();
}

void startMotor(double outputRpm) {
  if (!motionSafetyReady()) return;
  if (outputRpm > maxOutputRpm() || !zeroValid) return;
  if (motionState == MotionState::Swing) {
    pendingOutputRpm = outputRpm;
    return;
  }
  ControlCommand command = {};
  command.operation = 2;
  command.rpm = outputRpm;
  command.accel = ACCEL_TIME_RATIO;
  command.cruise = CRUISE_TIME_RATIO;
  command.decel = DECEL_TIME_RATIO;
  startCommand(command);
}

// 停止会保留完整多圈计数，取消待启动模式并平滑返回上电原始零点。
void requestReturnToZero() {
  if (!motionSafetyReady()) return;
  portENTER_CRITICAL(&networkMux);
  const bool reserved = networkReservation;
  if (!reserved) { publishedStatus.otaReady = false; publishedStatus.networkIdleReady = false; }
  portEXIT_CRITICAL(&networkMux);
  if (reserved) return;
  deferredOperation = 0;
  pendingOutputRpm = 0.0;
  pendingRatios = false;
  pendingSwingSettings = false;
  if (!zeroValid || otaInProgress) return;
  if (motionState == MotionState::Returning || motionState == MotionState::Settling) return;
  brakeForTransition();
}

// 急停只做软件脉冲中断及使能脱机，不调用制动、回零或任何延迟。
void emergencyStopMotor() {
  gentleFinishRequested=false;gentleSegment=false;
  digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);
  setDriverEnabled(false);
  motionState = MotionState::Idle;
  targetSteps = positionSteps;
  segmentSteps = completedSteps = 0;
  deferredOperation = 0;
  pendingOutputRpm = 0.0;
  pendingRatios = false;
  pendingSwingSettings = false;
  zeroValid = false;
  resetAfterReturn = false;
  if (controlQueue) xQueueReset(controlQueue);
  if (stopQueue) xQueueReset(stopQueue);
  portENTER_CRITICAL(&networkMux);
  publishedStatus.otaReady = false;
  publishedStatus.networkIdleReady = false;
  portEXIT_CRITICAL(&networkMux);
}

bool processEmergencyStop() {
  if (!emergencyQueue) return false;
  ControlCommand command = {};
  if (xQueueReceive(emergencyQueue, &command, 0) != pdTRUE) return false;
  emergencyStopMotor();
  lastNetworkCommandId = command.id;
  lastNetworkCommandError[0] = '\0';
  return true;
}

// 复位沿原始多圈坐标回零，绝不把任意当前位置重新命名为零点。
void requestReset() {
  if (!zeroValid) {
    snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "零点已失效，请先脱机摆正并确认校准后再复位。");
    return;
  }
  resetAfterReturn = true;
  if (motionState == MotionState::Settling && positionSteps == 0) {
    restoreDefaults();
    return;
  }
  requestReturnToZero();
}

// 待生效参数只在零速端点应用，不更改已经走出的累计脉冲。
void applyPendingSettings() {
  if (pendingSwingSettings) {
    applySwingSettings(pendingSwingCommand);
    pendingSwingSettings = false;
  }
  if (pendingRatios) {
    ACCEL_TIME_RATIO = pendingAccelRatio;
    CRUISE_TIME_RATIO = pendingCruiseRatio;
    DECEL_TIME_RATIO = pendingDecelRatio;
    pendingRatios = false;
  }
  if (pendingOutputRpm > 0.0) {
    applySpeed(pendingOutputRpm);
    pendingOutputRpm = 0.0;
  }
}

void handleSerial() {
  // 每次只处理一个字符，回车、换行及其他字符均忽略。
  if (Serial.available() <= 0) return;
  if (!prepareControlActivity()) return;

  const char command = static_cast<char>(Serial.read());
  if (command == 'A') startMotor(OUTPUT_A_RPM);
  if (command == 'B') startMotor(OUTPUT_B_RPM);
  if (command == 'C') startMotor(OUTPUT_C_RPM);
  if (command == 'D') startMotor(OUTPUT_D_RPM);
  if (command == 'E') startMotor(OUTPUT_E_RPM);
  if (command == '0') { resetAfterReturn = false; requestReturnToZero(); }
}

void serviceMotor() {
  // 使能等待、回零后保持及脱机状态均不得发脉冲。
  if (!driverEnabled || (!profileMotion(motionState) && motionState != MotionState::Braking)) return;
  // 最后一层统一保护，回零等直接规划路径也不能绕过使能建立时间。
  const uint64_t nowUs = timeUs();
  if (nowUs < enableReadyUs || nowUs < nextPulseDueUs) return;

  if (segmentSteps == 0) {
    if (gentleFinishRequested) { gentleSegment=false;dispatchDeferred(); }
    else configureNextSwingSegment();
    return;
  }
  const uint64_t pulseStartUs = timeUs();
  // 对所有运动状态再次限制真实脉冲间隔，端点换段也不能绕过最高速度。
  if (lastPulseStartUs>0 && pulseStartUs-lastPulseStartUs<minPulseIntervalUs) {
    nextPulseDueUs=lastPulseStartUs+minPulseIntervalUs;
    return;
  }
  lastPulseStartUs = pulseStartUs;
  digitalWrite(STEP_PIN, PULSE_ACTIVE_LEVEL);
  delayMicroseconds(PULSE_WIDTH_US);
  digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);

  positionSteps += travelDirection;
  ++completedSteps;

  if (completedSteps == segmentSteps) {
    if (motionState == MotionState::Swing) {
      // 正常端点已减速到零，再换向启动下一段，中心始终是上电原始零点。
      if (gentleFinishRequested) { dispatchDeferred();return; }
      applyPendingSettings();
      configureNextSwingSegment();
    } else if (motionState == MotionState::Braking) {
      dispatchDeferred();
    } else if (motionState == MotionState::Returning) {
      finishReturnToZero();
    } else {
      // 指定角度或定时旋转完成后保留当前位置和保持力，不重新定义零点。
      applyPendingSettings();
      motionState = MotionState::Idle;
    }
    return;
  }

  const uint64_t newPlannedOffsetUs = plannedPulseOffsetUs(completedSteps + 1);
  uint64_t intervalUs = newPlannedOffsetUs - previousPlannedOffsetUs;
  previousPlannedOffsetUs = newPlannedOffsetUs;

  // 向上取整的最小间隔，防止微秒量化导致脉冲频率略高于最高设置值。
  if (intervalUs < minPulseIntervalUs) intervalUs = minPulseIntervalUs;

  // 从本次实际脉冲时刻安排下一脉冲；系统延迟后不密集补发。
  // 软件调度和微秒量化会使实际运行时间略长于理论值。
  nextPulseDueUs = pulseStartUs + intervalUs;
}

// 非阻塞管理使能等待和回零后的延迟脱机，等待期间仍能接收串口命令。
void serviceDriverPower() {
  const uint64_t now = timeUs();
  if (motionState == MotionState::Waking && now >= enableReadyUs) {
    motionState = wakingState;
    configureSegment(wakingTarget, false);
  } else if (motionState == MotionState::Settling && now >= releaseDueUs) {
    if (positionSteps == 0 && targetSteps == 0) {
      setDriverEnabled(false);
      motionState = MotionState::Idle;
      queueDeviceLog(DeviceLogInfo, "已输出脱机指令，发送 A 至 E 可重新选档启动。");
    } else {
      // 保护检查不通过时不脱机，以免错误取消机构保持力。
      motionState = MotionState::Idle;
      queueDeviceLog(DeviceLogInfo, "位置检查异常，未执行自动脱机。");
    }
  }
}

// 电机任务发布状态副本，网络任务不会直接读取正在变化的曲线变量。
void publishDeviceStatus() {
  DeviceSnapshot s = {};
  s.sleeping = deviceSleeping;
  s.sleepAfterSeconds = sleepAfterSeconds;
  s.idleSeconds = idleTracking ? static_cast<uint32_t>(millis() - idleSinceMs) / 1000 : 0;
  s.watchdogReady = watchdogReady;
  s.powerReady = powerClockReady;
  s.state = static_cast<uint8_t>(motionState);
  s.driverEnabled = driverEnabled;
  s.networkIdleReady = motionState == MotionState::Idle && !otaInProgress;
  s.otaReady = zeroValid && motionState == MotionState::Idle && positionSteps == 0 &&
               (!USE_ENB_CONTROL || !driverEnabled);
  s.pulsesPerRev=PULSES_PER_REV;
  s.rpm = selectedOutputRpm;
  s.gearRatio = GEAR_RATIO;
  s.swingAngle = SWING_ANGLE_DEG;
  s.rampEnabled = rampEnabled;
  s.rampStep = rampStepDeg;
  s.gentleEnabled=gentleEnabled;s.gentlePeriod=gentlePeriod;s.gentleFade=gentleFade;s.gentleStart=gentleStart;
  s.gentleRpm=gentleRpm;s.gentleAccel=gentleAccel;s.gentleJerk=gentleJerk;s.gentleReturn=gentleReturn;
  s.gentleElapsed=gentleElapsed;s.segmentSeconds=swingTotalTimeS;s.gentleEffectivePeriod=gentleEffectivePeriod;
  s.currentSwingAmplitude = currentSwingAmplitude;
  s.maxRpm = maxOutputRpm();
  s.zeroValid = zeroValid;
  s.resetPending = resetAfterReturn;
  s.targetAngle = targetSteps * 360.0 / (PULSES_PER_REV * GEAR_RATIO);
  s.remainingSeconds = motionState == MotionState::TimedRotate ?
      fmax(0.0, swingTotalTimeS - plannedPulseOffsetUs(completedSteps) / 1000000.0) : 0.0;
  s.angle = positionSteps * 360.0 / (PULSES_PER_REV * GEAR_RATIO);
  s.accel = ACCEL_TIME_RATIO * 100.0;
  s.cruise = CRUISE_TIME_RATIO * 100.0;
  s.decel = DECEL_TIME_RATIO * 100.0;
  const double pulseRate = currentPulseRate();
  s.commandRpm = pulseRate * 60.0 / (PULSES_PER_REV * GEAR_RATIO);
  s.pending = pendingOutputRpm > 0.0 || pendingRatios || pendingSwingSettings || (gentleFinishRequested && deferredOperation == 2);
  s.pendingRpm = gentleFinishRequested && deferredOperation == 2 ? deferredCommand.rpm : pendingOutputRpm > 0.0 ? pendingOutputRpm : selectedOutputRpm;
  s.pendingAccel = (pendingRatios ? pendingAccelRatio : ACCEL_TIME_RATIO) * 100.0;
  s.pendingCruise = (pendingRatios ? pendingCruiseRatio : CRUISE_TIME_RATIO) * 100.0;
  s.pendingDecel = (pendingRatios ? pendingDecelRatio : DECEL_TIME_RATIO) * 100.0;
  s.pendingSwingAngle = pendingSwingSettings ? pendingSwingCommand.swingAngle : SWING_ANGLE_DEG;
  s.pendingRampEnabled = pendingSwingSettings ? pendingSwingCommand.rampEnabled : rampEnabled;
  s.pendingRampStep = pendingSwingSettings ? pendingSwingCommand.rampStep : rampStepDeg;
  s.lastCommandId = lastNetworkCommandId;
  snprintf(s.commandError, sizeof(s.commandError), "%s", lastNetworkCommandError);
  portENTER_CRITICAL(&networkMux);
  publishedStatus = s;
  portEXIT_CRITICAL(&networkMux);
}

// 停止指令走独立队列，并清除同一批未处理的启动、设置指令。
void processNetworkCommand() {
  if (!controlQueue || !stopQueue) return;
  // 先预约控制状态再出队，与网络更新检查使用同一把锁，杜绝静止状态竞争。
  portENTER_CRITICAL(&networkMux);
  const bool reserved = networkReservation;
  const bool waiting = uxQueueMessagesWaiting(stopQueue) || uxQueueMessagesWaiting(controlQueue);
  if (!reserved && waiting) { publishedStatus.otaReady = false; publishedStatus.networkIdleReady = false; }
  portEXIT_CRITICAL(&networkMux);
  if (reserved || !waiting) return;
  if (!prepareControlActivity()) return;
  ControlCommand command = {};
  if (xQueueReceive(stopQueue, &command, 0) == pdTRUE) {
    xQueueReset(controlQueue);
    lastNetworkCommandId = command.id;
    lastNetworkCommandError[0] = '\0';
    if (command.operation == 10) requestReset();
    else { resetAfterReturn = false; requestReturnToZero(); }
    return;
  }
  if (xQueueReceive(controlQueue, &command, 0) != pdTRUE) return;
  lastNetworkCommandId = command.id;
  lastNetworkCommandError[0] = '\0';
  if (otaInProgress) {
    snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "无线更新中，未应用指令。"); return;
  }
  if (command.operation == 11) {
    sleepAfterSeconds = command.sleepAfterSeconds;
    idleTracking = false;
    return;
  }
  if (command.operation == 6) {
    if (motionState != MotionState::Idle || !USE_ENB_CONTROL) {
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "必须先停止运动才能脱机校准。"); return;
    }
    setDriverEnabled(false);
    zeroValid = false;
    deferredOperation = 0;
    return;
  }
  if (command.operation == 7) {
    if (motionState != MotionState::Idle || driverEnabled || zeroValid) {
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "请先脱机并手动摆正后再确认零点。"); return;
    }
    // 仅用户明确确认手动复位时重新标定，正常模式切换绝不清零。
    positionSteps = targetSteps = 0;
    zeroValid = true;
    return;
  }
  if (command.operation == 8) {
    if (motionState != MotionState::Idle || positionSteps != 0 || !zeroValid || driverEnabled) {
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "请先回零停机脱机，再修改减速比。"); return;
    }
    const double candidatePulses=command.hasPulseSettings ? command.pulsesPerRev : PULSES_PER_REV;
    if (!isfinite(command.gearRatio) || command.gearRatio<1.0 || command.gearRatio>50.0 || candidatePulses*command.gearRatio>1200000.0) {
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "减速比须为一至五十，且当前脉冲组合必须支持至少一输出转每分钟。");return;
    }
    GEAR_RATIO = command.gearRatio;
    if (command.hasPulseSettings) PULSES_PER_REV=command.pulsesPerRev;
    updateDriveGeometry();
    applySpeed(fmin(selectedOutputRpm, maxOutputRpm()));
    return;
  }
  if (!motionSafetyReady()) return;
  if (!zeroValid || command.rpm > maxOutputRpm()) {
    snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "零点未校准或速度超过当前减速比允许值。"); return;
  }
  if ((command.operation == 1 || command.operation == 2) && !validGentleSettings(command)) {
    snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "柔和参数超限，请增大周期或降低摆幅，检查速度、加速度与变化率上限。");return;
  }
  if ((command.operation == 1 || command.operation == 2) && motionState == MotionState::Swing && (gentleEnabled || (command.hasGentleSettings && command.gentleEnabled))) {
    deferredCommand=command;deferredCommand.operation=2;deferredOperation=2;resetAfterReturn=false;brakeForTransition();return;
  }
  if (((command.operation == 1 && (motionState == MotionState::Swing || motionState == MotionState::Positioning || motionState == MotionState::TimedRotate)) ||
       (command.operation == 2 && motionState == MotionState::Swing))) {
    if (command.hasSwingSettings) {
      pendingSwingCommand = command;
      pendingSwingSettings = true;
    }
    pendingOutputRpm = command.rpm;
    pendingAccelRatio = command.accel;
    pendingCruiseRatio = command.cruise;
    pendingDecelRatio = command.decel;
    pendingRatios = true;
    return;
  }
  if (command.operation == 1) {
    if (motionState != MotionState::Idle) {
      snprintf(lastNetworkCommandError, sizeof(lastNetworkCommandError), "此模式运动中不能修改摇摆参数，请先回零。"); return;
    }
    applySwingSettings(command);
    ACCEL_TIME_RATIO = command.accel;
    CRUISE_TIME_RATIO = command.cruise;
    DECEL_TIME_RATIO = command.decel;
    applySpeed(command.rpm);
    return;
  }
  startCommand(command);
}

bool authorizedControl() {
  if (controlServer.header("X-Control-Key") == OTA_PASSWORD) return true;
  controlServer.send(401, "application/json", "{\"error\":\"设备控制密码不正确\"}");
  return false;
}

// 资源统计只由网络任务采样和读取，不加入电机脉冲循环，也不新增任务。
struct DeviceResources {
  bool sampled=false, cpuReady=false;
  uint32_t sampledMs=0, previousUs=0, previousIdle[2]={0,0};
  double cpu[2]={0.0,0.0};
  uint32_t heapTotal=0, heapFree=0, heapMinimum=0, heapLargest=0;
  uint32_t flashSize=0, appSize=0, appSlot=0, psramTotal=0, psramFree=0, cpuMhz=0;
};
DeviceResources deviceResources;
uint8_t motorTaskCore=1;

// 使用单核心空闲时间差值，不能把双核相加后误报超过百分之百。
double resourceBusyPercent(uint32_t idleDelta,uint32_t elapsedUs) {
  if (elapsedUs==0) return 0.0;
  return fmin(100.0,fmax(0.0,100.0*(1.0-static_cast<double>(idleDelta)/elapsedUs)));
}

void sampleDeviceResources() {
  const uint32_t nowMs=millis();
  if (deviceResources.sampled && static_cast<uint32_t>(nowMs-deviceResources.sampledMs)<1000) return;
  const uint32_t nowUs=static_cast<uint32_t>(esp_timer_get_time());
  deviceResources.cpuReady=false;
#if defined(CONFIG_FREERTOS_GENERATE_RUN_TIME_STATS) && CONFIG_FREERTOS_GENERATE_RUN_TIME_STATS && defined(CONFIG_FREERTOS_RUN_TIME_STATS_USING_ESP_TIMER) && CONFIG_FREERTOS_RUN_TIME_STATS_USING_ESP_TIMER
  const uint32_t idle0=static_cast<uint32_t>(ulTaskGetIdleRunTimeCounterForCore(0));
  const uint32_t idle1=static_cast<uint32_t>(ulTaskGetIdleRunTimeCounterForCore(1));
  const uint32_t elapsed=static_cast<uint32_t>(nowUs-deviceResources.previousUs);
  if (deviceResources.sampled && elapsed>=100000 && elapsed<=60000000) {
    deviceResources.cpu[0]=resourceBusyPercent(static_cast<uint32_t>(idle0-deviceResources.previousIdle[0]),elapsed);
    deviceResources.cpu[1]=resourceBusyPercent(static_cast<uint32_t>(idle1-deviceResources.previousIdle[1]),elapsed);
    deviceResources.cpuReady=true;
  }
  deviceResources.previousIdle[0]=idle0;deviceResources.previousIdle[1]=idle1;
#endif
  deviceResources.previousUs=nowUs;
  const uint32_t caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
  deviceResources.heapTotal=heap_caps_get_total_size(caps);
  deviceResources.heapFree=heap_caps_get_free_size(caps);
  deviceResources.heapMinimum=heap_caps_get_minimum_free_size(caps);
  deviceResources.heapLargest=heap_caps_get_largest_free_block(caps);
  if (!deviceResources.sampled) {
    deviceResources.flashSize=ESP.getFlashChipSize();
    deviceResources.appSize=ESP.getSketchSize();
    const esp_partition_t* running=esp_ota_get_running_partition();
    deviceResources.appSlot=running ? running->size : 0;
    deviceResources.psramTotal=ESP.getPsramSize();
  }
  deviceResources.cpuMhz=getCpuFrequencyMhz();
  deviceResources.psramFree=deviceResources.psramTotal ? ESP.getFreePsram() : 0;
  deviceResources.sampledMs=nowMs;deviceResources.sampled=true;
}

void sendDeviceStatus() {
  if (!authorizedControl()) return;
  DeviceSnapshot s;
  portENTER_CRITICAL(&networkMux);
  s = publishedStatus;
  portEXIT_CRITICAL(&networkMux);
  const char* states[] = {"idle", "waking", "swing", "braking", "returning", "settling", "positioning", "rotating"};
  // 单一网络任务串行处理请求，复用缓冲以减少每秒多次申请释放与扩容。
  static String json;
  if (!json.reserve(3584)) {
    controlServer.send(503,"application/json","{\"error\":\"状态内存不足，请稍后重试\"}");return;
  }
  json = "{\"device\":\"JEF-SWING\",\"protocol\":1,\"firmware\":\"panel-13\",\"state\":\"";
  json += s.state < 8 ? states[s.state] : "unknown";
  json += "\",\"driverEnabled\":";
  json += s.driverEnabled ? "true" : "false";
  json += ",\"rpm\":" + String(s.rpm, 2);
  json += ",\"maxRpm\":" + String(s.maxRpm, 1);
  json += ",\"codeVersion\":\"1.17.4\",\"capabilities\":[\"wifiSignal\",\"enableSettle300\",\"enableTiming\",\"powerStandby\",\"taskWatchdog\",\"eventLogs\",\"resourceStats\",\"gentleSpeedCap\",\"pulseConfig\",\"gentleSwing\",\"swingSettings\",\"resetDefaults\",\"reset\",\"emergencyStop\",\"fullProfile\",\"position\",\"rotate\",\"calibrate\",\"gearRatio\"]";
  // 只在网络任务的状态请求中读取设备与路由器之间的RSSI，不进入电机脉冲路径。
  const bool wifiConnected = WiFi.status() == WL_CONNECTED;
  json += ",\"wifiConnected\":"; json += wifiConnected ? "true" : "false";
  json += ",\"wifiRssi\":"; if (wifiConnected) json += String(WiFi.RSSI()); else json += "null";
  json += ",\"enableSettleMs\":" + String(ENABLE_SETTLE_MS);
  json += ",\"enableHigh\":"; json += EN_DISABLED_LEVEL == LOW ? "true" : "false";
  json += ",\"sleeping\":"; json += s.sleeping ? "true" : "false";
  json += ",\"sleepAfterSeconds\":" + String(s.sleepAfterSeconds);
  json += ",\"idleSeconds\":" + String(s.idleSeconds);
  json += ",\"powerMode\":\"wifi-modem-cpu-idle\",\"powerReady\":"; json += s.powerReady ? "true" : "false";
  json += ",\"watchdogReady\":"; json += s.watchdogReady ? "true" : "false";
  json += ",\"watchdogTimeoutSeconds\":15,\"resetReason\":" + String(static_cast<uint32_t>(bootResetReason));
  json += ",\"swingAngle\":" + String(s.swingAngle, 1);
  json += ",\"rampEnabled\":";
  json += s.rampEnabled ? "true" : "false";
  json += ",\"rampStep\":" + String(s.rampStep, 1);
  json += ",\"currentSwingAmplitude\":" + String(s.currentSwingAmplitude, 2);
  json += ",\"gentleEnabled\":";json += s.gentleEnabled ? "true" : "false";
  json += ",\"gentlePeriod\":"+String(s.gentlePeriod,2)+",\"gentleFade\":"+String(s.gentleFade,1);
  json += ",\"gentleStart\":"+String(s.gentleStart,1)+",\"gentleRpm\":"+String(s.gentleRpm,1);
  json += ",\"gentleAccel\":"+String(s.gentleAccel,1)+",\"gentleJerk\":"+String(s.gentleJerk,1);
  json += ",\"gentleEffectivePeriod\":"+String(s.gentleEffectivePeriod,2);
  json += ",\"gentleReturn\":"+String(s.gentleReturn,2)+",\"gentleElapsed\":"+String(s.gentleElapsed,2)+",\"segmentSeconds\":"+String(s.segmentSeconds,3);
  json += ",\"resources\":{\"sampled\":";json+=deviceResources.sampled ? "true" : "false";
  json += ",\"cpuReady\":";json+=deviceResources.cpuReady ? "true" : "false";
  json += ",\"cpu0\":"+String(deviceResources.cpu[0],1)+",\"cpu1\":"+String(deviceResources.cpu[1],1);
  json += ",\"sampleAgeMs\":"+String(static_cast<uint32_t>(millis()-deviceResources.sampledMs));
  json += ",\"heapTotal\":"+String(deviceResources.heapTotal)+",\"heapFree\":"+String(deviceResources.heapFree);
  json += ",\"heapMinimum\":"+String(deviceResources.heapMinimum)+",\"heapLargest\":"+String(deviceResources.heapLargest);
  json += ",\"flashSize\":"+String(deviceResources.flashSize)+",\"appSize\":"+String(deviceResources.appSize)+",\"appSlot\":"+String(deviceResources.appSlot);
  json += ",\"psramTotal\":"+String(deviceResources.psramTotal)+",\"psramFree\":"+String(deviceResources.psramFree);
  json += ",\"cpuMhz\":"+String(deviceResources.cpuMhz)+",\"motorCore\":"+String(motorTaskCore)+"}";
  json += ",\"pulsesPerRev\":"+String(s.pulsesPerRev);
  json += ",\"gearRatio\":" + String(s.gearRatio, 3);
  json += ",\"resetPending\":";
  json += s.resetPending ? "true" : "false";
  json += ",\"targetAngle\":" + String(s.targetAngle, 3);
  json += ",\"remainingSeconds\":" + String(s.remainingSeconds, 2);
  json += ",\"zeroValid\":";
  json += s.zeroValid ? "true" : "false";
  json += ",\"presets\":[" + String(OUTPUT_A_RPM, 1) + "," + String(OUTPUT_B_RPM, 1) + "," +
      String(OUTPUT_C_RPM, 1) + "," + String(OUTPUT_D_RPM, 1) + "," + String(OUTPUT_E_RPM, 1) + "]";
  json += ",\"commandRpm\":" + String(s.commandRpm, 2);
  json += ",\"angle\":" + String(s.angle, 3);
  json += ",\"accelPercent\":" + String(s.accel, 3);
  json += ",\"cruisePercent\":" + String(s.cruise, 3);
  json += ",\"decelPercent\":" + String(s.decel, 3);
  json += ",\"lastCommandId\":" + String(s.lastCommandId);
  // 错误文本由固件固定定义，不包含用户输入、引号或反斜杠。
  json += ",\"commandError\":\"" + String(s.commandError) + "\",\"pending\":";
  if (s.pending) {
    json += "{\"rpm\":" + String(s.pendingRpm, 2);
    json += ",\"accelPercent\":" + String(s.pendingAccel, 3);
    json += ",\"cruisePercent\":" + String(s.pendingCruise, 3);
    json += ",\"decelPercent\":" + String(s.pendingDecel, 3);
    json += ",\"swingAngle\":" + String(s.pendingSwingAngle, 1);
    json += ",\"rampEnabled\":";
    json += s.pendingRampEnabled ? "true" : "false";
    json += ",\"rampStep\":" + String(s.pendingRampStep, 1) + "}";
  } else {
    json += "null";
  }
  json += "}";
  controlServer.sendHeader("Cache-Control", "no-store");
  controlServer.send(200, "application/json; charset=utf-8", json);
}

bool readControlNumber(const char* name, double& value) {
  if (!controlServer.hasArg(name)) return false;
  const String text = controlServer.arg(name);
  if (text.length() == 0 || text.length() > 24) return false;
  char* end = nullptr;
  value = strtod(text.c_str(), &end);
  return end != text.c_str() && *end == '\0' && isfinite(value);
}

void receiveDeviceCommand() {
  if (!authorizedControl()) return;
  static uint32_t sequence = 0;
  ControlCommand command = {};
  const String operation = controlServer.arg("operation");
  if (operation == "emergency") {
    if (!USE_ENB_CONTROL) {
      controlServer.send(409, "application/json", "{\"error\":\"未启用使能控制，无法执行急停脱机\"}"); return;
    }
    command.operation = 9;
  }
  else if (operation == "standby") {
    double seconds = 0;
    if (!readControlNumber("sleepAfterSeconds", seconds) || seconds < 0 || seconds > 86400 || seconds != floor(seconds)) {
      controlServer.send(400, "application/json", "{\"error\":\"待机时间须为零至八万六千四百秒整数，零表示禁用\"}"); return;
    }
    command.operation = 11; command.sleepAfterSeconds = static_cast<uint32_t>(seconds);
  }
  else if (operation == "reset") command.operation = 10;
  else if (operation == "stop") command.operation = 3;
  else if (operation == "release") command.operation = 6;
  else if (operation == "zero") command.operation = 7;
  else if (operation == "gear") {
    command.operation = 8;
    if (controlServer.hasArg("pulsesPerRev")) {
      double pulses=0;
      if (!readControlNumber("pulsesPerRev",pulses) || pulses<200 || pulses>51200 || pulses!=floor(pulses)) {
        controlServer.send(400,"application/json","{\"error\":\"每圈脉冲数须为200至51200整数，并与驱动器拨码一致\"}");return;
      }
      command.hasPulseSettings=true;command.pulsesPerRev=static_cast<uint32_t>(pulses);
    }
    if (!readControlNumber("gearRatio", command.gearRatio) || command.gearRatio < 1.0 ||
        command.gearRatio > 50.0 || fabs(command.gearRatio * 1000.0 - round(command.gearRatio * 1000.0)) > 0.000001) {
      controlServer.send(400, "application/json", "{\"error\":\"减速比范围一至五十，最多三位小数\"}"); return;
    }
  } else if (operation == "start" || operation == "configure" || operation == "position" || operation == "rotate") {
    command.operation = operation == "start" ? 2 : operation == "configure" ? 1 : operation == "position" ? 4 : 5;
    if (!readControlNumber("rpm", command.rpm) || !readControlNumber("accelPercent", command.accel) ||
        !readControlNumber("cruisePercent", command.cruise) || !readControlNumber("decelPercent", command.decel) ||
        command.rpm < 1.0 || command.rpm > OUTPUT_MAX_RPM ||
        fabs(command.rpm * 10.0 - round(command.rpm * 10.0)) > 0.000001 ||
        command.accel < 0.0 || command.accel > 100.0 || command.decel < 0.0 || command.decel > 100.0 ||
        command.cruise < 0.0 || command.cruise > 100.0 ||
        fabs(command.accel + command.cruise + command.decel - 100.0) > 0.0001) {
      controlServer.send(400, "application/json", "{\"error\":\"速度或时间比例无效\"}"); return;
    }
    if ((command.operation == 1 || command.operation == 2) &&
        (controlServer.hasArg("swingAngle") || controlServer.hasArg("rampEnabled") || controlServer.hasArg("rampStep"))) {
      const String ramp = controlServer.arg("rampEnabled");
      if (!readControlNumber("swingAngle", command.swingAngle) || command.swingAngle < 20.0 || command.swingAngle > 90.0 ||
          fabs(command.swingAngle * 10.0 - round(command.swingAngle * 10.0)) > 0.000001 ||
          !readControlNumber("rampStep", command.rampStep) || command.rampStep < 1.0 || command.rampStep > 10.0 ||
          fabs(command.rampStep - round(command.rampStep)) > 0.000001 ||
          !controlServer.hasArg("rampEnabled") || (ramp != "true" && ramp != "false" && ramp != "1" && ramp != "0")) {
        controlServer.send(400, "application/json", "{\"error\":\"单侧摆角范围二十至九十度，增量须为一至十度整数，递增开关无效\"}"); return;
      }
      command.hasSwingSettings = true;
      command.rampEnabled = ramp == "true" || ramp == "1";
    }
    if ((command.operation == 1 || command.operation == 2) &&
        (controlServer.hasArg("gentleEnabled") || controlServer.hasArg("gentlePeriod") || controlServer.hasArg("gentleFade") || controlServer.hasArg("gentleStart") || controlServer.hasArg("gentleRpm") || controlServer.hasArg("gentleAccel") || controlServer.hasArg("gentleJerk") || controlServer.hasArg("gentleReturn"))) {
      const String flag=controlServer.arg("gentleEnabled");
      if ((flag!="true" && flag!="false") || !readControlNumber("gentlePeriod",command.gentlePeriod) || command.gentlePeriod<0.1 || command.gentlePeriod>5.0 || fabs(command.gentlePeriod*100.0-round(command.gentlePeriod*100.0))>0.000001 ||
          !readControlNumber("gentleFade",command.gentleFade) || command.gentleFade<0.1 || command.gentleFade>120.0 ||
          !readControlNumber("gentleStart",command.gentleStart) || command.gentleStart<0.0 || command.gentleStart>90.0 ||
          !readControlNumber("gentleRpm",command.gentleRpm) || command.gentleRpm<1.0 || command.gentleRpm>100.0 ||
          !readControlNumber("gentleAccel",command.gentleAccel) || command.gentleAccel<1.0 || command.gentleAccel>100000.0 ||
          !readControlNumber("gentleJerk",command.gentleJerk) || command.gentleJerk<1.0 || command.gentleJerk>1000000.0 ||
          !readControlNumber("gentleReturn",command.gentleReturn) || command.gentleReturn<0.1 || command.gentleReturn>10.0) {
        controlServer.send(400,"application/json","{\"error\":\"柔和参数无效：周期0.10至5.00秒，渐强0.1至120秒，起幅0至最大摆角，回零0.1至10秒\"}");return;
      }
      command.hasGentleSettings=true;command.gentleEnabled=flag=="true";
    }
    if (command.operation == 4 && (!readControlNumber("angle", command.angle) || command.angle < 0.0 || command.angle > 360.0)) {
      controlServer.send(400, "application/json", "{\"error\":\"角度范围零至三百六十度\"}"); return;
    }
    if (command.operation == 5) {
      double direction = 0;
      if (!readControlNumber("duration", command.duration) || command.duration < 0.1 || command.duration > 3600.0 ||
          !readControlNumber("direction", direction) || (direction != 1.0 && direction != -1.0)) {
        controlServer.send(400, "application/json", "{\"error\":\"时间范围零点一至三千六百秒，方向只能为正一或负一\"}"); return;
      }
      command.direction = static_cast<int8_t>(direction);
    }
    command.accel /= 100.0;
    command.cruise /= 100.0;
    command.decel /= 100.0;
  } else {
    controlServer.send(400, "application/json", "{\"error\":\"未知设备命令\"}"); return;
  }
  command.id = ++sequence;
  const BaseType_t accepted = command.operation == 9 ? xQueueOverwrite(emergencyQueue, &command) :
      (command.operation == 3 || command.operation == 10) ? xQueueOverwrite(stopQueue, &command) : xQueueSend(controlQueue, &command, 0);
  if (accepted != pdTRUE) {
    controlServer.send(503, "application/json", "{\"error\":\"设备队列已满，请等待状态更新\"}");
    return;
  }
  const String message = command.operation == 9 ? "急停已接收，立即停止脉冲并脱机，之后需手动校准零点。" : command.operation == 10 ? "复位已接收，回到原始零点后恢复十五比一、七十八度、五度增量及默认速度曲线，关闭递增并停机。" : command.operation == 3 ? "回零请求已接收，等待设备执行。" :
      "请求已接收，执行结果请查看设备状态。";
  String response = "{\"device\":\"JEF-SWING\",\"protocol\":1,\"accepted\":true,\"commandId\":";
  response += String(command.id) + ",\"message\":\"" + message + "\"}";
  controlServer.send(202, "application/json; charset=utf-8", response);
}

// 只有已经停止且位于零点才处理更新请求，运动中不进行固件写入。
bool readyForOta() {
  portENTER_CRITICAL(&networkMux);
  const bool ready = publishedStatus.otaReady;
  portEXIT_CRITICAL(&networkMux);
  return ready;
}

// 彩灯由独立任务控制，使用开发板包自带驱动；同色不反复发送数据。
void writeWifiIndicatorColor(uint8_t red, uint8_t green, uint8_t blue) {
  if (wifiIndicatorColorValid && red == wifiIndicatorRed && green == wifiIndicatorGreen && blue == wifiIndicatorBlue) return;
  wifiIndicatorColorValid = true;
  wifiIndicatorRed = red; wifiIndicatorGreen = green; wifiIndicatorBlue = blue;
  const bool on = red != 0 || green != 0 || blue != 0;
  if (WIFI_LED_IS_RGB) {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    rgbLedWrite(WIFI_LED_PIN, red, green, blue);
#else
    neopixelWrite(WIFI_LED_PIN, red, green, blue);
#endif
  } else {
    // 普通单色指示灯只能亮灭，不能显示颜色。
    digitalWrite(WIFI_LED_PIN, on ? WIFI_LED_ACTIVE_LEVEL :
                 (WIFI_LED_ACTIVE_LEVEL == HIGH ? LOW : HIGH));
  }
  wifiIndicatorOn = on;
}

void writeWifiIndicator(bool on) {
  writeWifiIndicatorColor(on ? WIFI_LED_BRIGHTNESS : 0, 0, 0);
}

// 单次呼吸使用余弦包络，起止亮度及亮度变化速度均为零。
float wifiBreathWeight(uint32_t ageMs) {
  if (ageMs >= WIFI_LED_BREATH_MS) return 0.0f;
  const float phase = static_cast<float>(ageMs) / WIFI_LED_BREATH_MS;
  return 0.5f - 0.5f * cosf(6.28318530718f * phase);
}

// 随机选择不同的下一种原色，重叠时自然混合出过渡颜色。
uint8_t nextWifiBreathColor(uint8_t current) {
  return (current + 1 + esp_random() % 2) % 3;
}

void initializeWifiIndicator() {
  if (!WIFI_LED_IS_RGB) pinMode(WIFI_LED_PIN, OUTPUT);
  wifiIndicatorMode = 255;
  wifiIndicatorColorValid = false;
  wifiIndicatorChangedMs = millis();
  writeWifiIndicator(true);
}

// 无阻塞更新；未联网优先红闪，联网运行红绿蓝轮换，联网静止随机重叠呼吸。
void serviceWifiIndicator() {
  const bool connected = networkConfigured && WiFi.status() == WL_CONNECTED;
  const uint32_t nowMs = millis();
  uint8_t state;
  bool sleeping;
  portENTER_CRITICAL(&networkMux);
  state = publishedStatus.state;
  sleeping = publishedStatus.sleeping;
  portEXIT_CRITICAL(&networkMux);
  const bool moving = state == static_cast<uint8_t>(MotionState::Waking) ||
      state == static_cast<uint8_t>(MotionState::Swing) || state == static_cast<uint8_t>(MotionState::Braking) ||
      state == static_cast<uint8_t>(MotionState::Returning) || state == static_cast<uint8_t>(MotionState::Positioning) ||
      state == static_cast<uint8_t>(MotionState::TimedRotate);
  const uint8_t mode = !connected ? 0 : moving ? 2 : sleeping ? 3 : 1;
  if (mode != wifiIndicatorMode) {
    wifiIndicatorMode = mode;
    wifiIndicatorChangedMs = nowMs;
    if (mode == 1) {
      wifiBreathStartedMs = nowMs;
      wifiBreathFrameMs = nowMs - WIFI_LED_FRAME_MS;
      wifiBreathColor = esp_random() % 3;
      wifiBreathPreviousColor = 255;
      for (uint32_t i=0;i<WIFI_LED_BREATH_SLOTS;++i) wifiBreathColors[i]=255;
      wifiBreathColors[0]=wifiBreathColor;
    }
  }
  const uint32_t elapsed = static_cast<uint32_t>(nowMs - wifiIndicatorChangedMs);
  if (mode == 0) {
    writeWifiIndicator((elapsed / WIFI_LED_BLINK_MS) % 2 == 0);
    return;
  }
  if (mode == 3) {
    writeWifiIndicatorColor(0, WIFI_LED_BRIGHTNESS, 0);
    return;
  }
  if (mode == 2) {
    const uint8_t color = (elapsed / WIFI_LED_RUN_MS) % 3;
    writeWifiIndicatorColor(color == 0 ? WIFI_LED_BRIGHTNESS : 0,
                            color == 1 ? WIFI_LED_BRIGHTNESS : 0,
                            color == 2 ? WIFI_LED_BRIGHTNESS : 0);
    return;
  }
  if (static_cast<uint32_t>(nowMs - wifiBreathFrameMs) < WIFI_LED_FRAME_MS) return;
  wifiBreathFrameMs = nowMs;
  uint32_t age = static_cast<uint32_t>(nowMs - wifiBreathStartedMs);
  if (age >= WIFI_LED_SPACING_MS) {
    // 只保留仍在呼吸周期内的颜色；长时间延迟最多处理固定数量，不补写灯帧。
    const uint32_t advances=static_cast<uint32_t>(age/WIFI_LED_SPACING_MS);
    const uint32_t updates=advances<WIFI_LED_BREATH_SLOTS ? advances : WIFI_LED_BREATH_SLOTS;
    for (uint32_t n=0;n<updates;++n) {
      for (uint32_t i=WIFI_LED_BREATH_SLOTS-1;i>0;--i) wifiBreathColors[i]=wifiBreathColors[i-1];
      wifiBreathColors[0]=nextWifiBreathColor(wifiBreathColors[1]);
    }
    wifiBreathColor=wifiBreathColors[0];
    wifiBreathPreviousColor=wifiBreathColors[1];
    age %= WIFI_LED_SPACING_MS;
    wifiBreathStartedMs = nowMs - age;
  }
  float channels[3] = {0.0f,0.0f,0.0f};
  for (uint32_t i=0;i<WIFI_LED_BREATH_SLOTS;++i) {
    if (wifiBreathColors[i]<3) channels[wifiBreathColors[i]]+=wifiBreathWeight(age+i*WIFI_LED_SPACING_MS);
  }
  // 非相邻同色可能叠加，逐通道限亮，避免越界和亮度突跳。
  const uint8_t red=static_cast<uint8_t>(WIFI_LED_BRIGHTNESS*fminf(1.0f,channels[0])+0.5f);
  const uint8_t green=static_cast<uint8_t>(WIFI_LED_BRIGHTNESS*fminf(1.0f,channels[1])+0.5f);
  const uint8_t blue=static_cast<uint8_t>(WIFI_LED_BRIGHTNESS*fminf(1.0f,channels[2])+0.5f);
  writeWifiIndicatorColor(red, green, blue);
}

// 固定在另一处理器上，网页及无线连接等待不阻塞灯效，电机循环不增加灯光操作。
void wifiIndicatorTask(void* argument) {
  (void)argument;
  for (;;) {
    serviceWifiIndicator();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// 与桌面烧录工具共用定长格式，配置分区独立于两个 OTA 应用槽。
struct UsbNetworkConfig {
  char magic[8];
  char ssid[33];
  char password[64];
  char hostname[33];
};
static_assert(sizeof(UsbNetworkConfig) == 138, "USB network config layout");

const char* networkSsid = WIFI_SSID;
const char* networkPassword = WIFI_PASSWORD;
const char* networkHostname = OTA_HOSTNAME;

void readUsbNetworkConfig() {
  static UsbNetworkConfig config{};
  const esp_partition_t* partition = esp_partition_find_first(
      ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, "jefcfg");
  if (!partition || esp_partition_read(partition, 0, &config, sizeof(config)) != ESP_OK) return;
  if (memcmp(config.magic, "JEFWIFI1", 8) != 0 || !config.ssid[0] ||
      config.ssid[32] || config.password[63] || config.hostname[32]) return;

  networkSsid = config.ssid;
  networkPassword = config.password;
  if (config.hostname[0]) networkHostname = config.hostname;
}

void configureNetwork() {
  readUsbNetworkConfig();
  if (String(networkSsid) == "YOUR_WIFI_NAME" || networkSsid[0] == '\0' ||
      String(networkPassword) == "YOUR_WIFI_PASSWORD" ||
      String(OTA_PASSWORD) == "YOUR_OTA_PASSWORD" || OTA_PASSWORD[0] == '\0') {
    queueDeviceLog(DeviceLogInfo, "无线更新未启用：请在电机测试软件中通过 USB 烧录并填写 Wi-Fi。");
    return;
  }
  if (esp_ota_get_next_update_partition(nullptr) == nullptr) {
    queueDeviceLog(DeviceLogInfo, "无线更新未启用：当前分区没有备用应用区，请选择支持无线更新的分区后用数据线烧录。");
    return;
  }

  WiFi.persistent(false); // 已从配置分区读取，避免再次存入 Wi-Fi 驱动的 NVS。
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(networkHostname);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false); // 工作时优先响应，待机时再开启调制解调器节电。
  ArduinoOTA.setHostname(networkHostname);
  ArduinoOTA.setPort(OTA_PORT);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.onStart([]() {
    // 只有静止零点状态才调用更新处理函数；传输期间主循环会暂停。
    portENTER_CRITICAL(&networkMux);
    powerWakeRequested = true;
    portEXIT_CRITICAL(&networkMux);
    otaInProgress = true;
    pendingOutputRpm = 0.0;
    digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);
    setDriverEnabled(false);
    queueDeviceLog(DeviceLogInfo, "开始无线更新，电机保持停止；请勿移动输出轴或切断电源。");
  });
  ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
    (void)progress; (void)total;
    feedNetworkWatchdog(); // 只证明网络任务活着，不能代替电机任务喂狗。
  });
  ArduinoOTA.onEnd([]() {
    // 成功后保持启动锁，等待更新库自动重启，不能在重启前恢复运动。
    queueDeviceLog(DeviceLogInfo, "无线更新完成，即将重启；重启位置会重新记为零点。");
  });
  ArduinoOTA.onError([](ota_error_t error) {
    otaInProgress = false;
    digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);
    setDriverEnabled(false);
    char message[64];
    snprintf(message, sizeof(message), "无线更新失败，错误代码：%u", static_cast<unsigned int>(error));
    queueDeviceLog(DeviceLogError, message);
    queueDeviceLog(DeviceLogInfo, "电机保持停止，可重试上传；也可使用数据线恢复固件。");
  });
  const char* headerNames[] = {"X-Control-Key"};
  controlServer.collectHeaders(headerNames, 1);
  controlServer.on("/api/status", HTTP_GET, sendDeviceStatus);
  controlServer.on("/api/logs", HTTP_GET, sendDeviceLogs);
  controlServer.on("/api/control", HTTP_POST, receiveDeviceCommand);
  controlServer.onNotFound([]() {
    controlServer.send(404, "application/json", "{\"error\":\"设备接口不存在\"}");
  });
  controlServer.begin();
  networkConfigured = true;
}

// 不等待联网，不在运动期间扫描、重连或处理更新，减少对软件脉冲的干扰。
void serviceNetwork() {
  if (!networkConfigured) return;

  const uint32_t nowMs = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiWasConnected) {
      queueDeviceLog(DeviceLogInfo, "无线网络已断开，电机串口控制仍可使用。");
      wifiWasConnected = false;
    }
    if (!wifiAttempted || static_cast<uint32_t>(nowMs - wifiLastAttemptMs) >= WIFI_RETRY_MS) {
      wifiAttempted = true;
      wifiLastAttemptMs = nowMs;
      WiFi.begin(networkSsid, networkPassword);
      queueDeviceLog(DeviceLogInfo, "正在连接路由器，程序不会等待联网而阻塞电机控制。");
    }
    return;
  }

  if (!otaStarted) {
    ArduinoOTA.begin();
    otaStarted = true;
  }
  if (!wifiWasConnected) {
    wifiWasConnected = true;
    char message[DEVICE_LOG_TEXT_BYTES];
    snprintf(message, sizeof(message), "无线网络已连接，IP：%s", WiFi.localIP().toString().c_str());
    queueDeviceLog(DeviceLogInfo, message);
    snprintf(message, sizeof(message), "设备名：%.64s；网卡：%s", networkHostname, WiFi.macAddress().c_str());
    queueDeviceLog(DeviceLogInfo, message);
    queueDeviceLog(DeviceLogInfo, "请在开发环境中选择该设备的网络端口；更新前发送 0 并等待回零脱机。");
    queueDeviceLog(DeviceLogInfo, "控制面板接口已就绪，控制密码与代码顶部的更新密码相同。");
  }
  if (readyForOta()) ArduinoOTA.handle();
}


void observeDeviceLogState() {
  static uint8_t previousState = 255;
  static bool previousEnabled = false;
  static uint32_t previousCommand = 0;
  DeviceSnapshot state;
  portENTER_CRITICAL(&networkMux);
  state = publishedStatus;
  portEXIT_CRITICAL(&networkMux);
  if (state.state != previousState || state.driverEnabled != previousEnabled) {
    const char* names[] = {"已停止", "启动准备", "正在摇摆", "正在制动", "正在回零", "零点保持", "指定角度运动", "连续旋转"};
    char text[DEVICE_LOG_TEXT_BYTES];
    snprintf(text, sizeof(text), "%s；驱动%s；输出轴角度%.2f度；最高%.1f转。", state.state < 8 ? names[state.state] : "状态未知", state.driverEnabled ? "已使能" : "已脱机", state.angle, state.rpm);
    queueDeviceLog(DeviceLogInfo, text);
    previousState = state.state;
    previousEnabled = state.driverEnabled;
  }
  if (state.lastCommandId != previousCommand) {
    char text[DEVICE_LOG_TEXT_BYTES];
    snprintf(text, sizeof(text), "指令%lu：%s", static_cast<unsigned long>(state.lastCommandId), state.commandError[0] ? state.commandError : state.pending ? "已接收，参数等待零速端点生效。" : "已处理。");
    queueDeviceLog(state.commandError[0] ? DeviceLogWarn : DeviceLogInfo, text);
    previousCommand = state.lastCommandId;
  }
}

// 网页收发可能等待网络，放到另一处理器任务，不能放进电机脉冲循环。
void networkTask(void* argument) {
  (void)argument;
  for (;;) {
    feedNetworkWatchdog();
    drainDeviceLogs();
    observeDeviceLogState();
    sampleDeviceResources();
    // 灯效由独立任务更新，网页请求等待时不会阻塞灯效。
    if (networkConfigured) {
      controlServer.handleClient();
      portENTER_CRITICAL(&networkMux);
      const bool reserved = publishedStatus.networkIdleReady && !networkReservation &&
          !uxQueueMessagesWaiting(controlQueue) && !uxQueueMessagesWaiting(stopQueue) && !uxQueueMessagesWaiting(emergencyQueue);
      if (reserved) networkReservation = true;
      portEXIT_CRITICAL(&networkMux);
      if (reserved) {
        serviceNetwork();
        portENTER_CRITICAL(&networkMux);
        networkReservation = false;
        portEXIT_CRITICAL(&networkMux);
      }
    }
    vTaskDelay(pdMS_TO_TICKS(5));
  }
}

void setup() {
  motorTaskCore=xPortGetCoreID();
  pinMode(STEP_PIN, OUTPUT);
  pinMode(DIR_PIN, OUTPUT);
  digitalWrite(STEP_PIN, PULSE_IDLE_LEVEL);
  digitalWrite(DIR_PIN, FORWARD_DIR_LEVEL);
  if (USE_ENB_CONTROL) pinMode(EN_PIN, OUTPUT);
  // 上电默认不运动并发出脱机指令；零点仍来自当前上电位置。
  setDriverEnabled(false);
  minPulseIntervalUs =
      static_cast<uint64_t>(ceil(1000000.0 / selectedPulseRate));

  initializeDeviceLogs();
  initializeDeviceSafety();
  Serial.begin(115200); // 只保留接收控制字符，不打印调试内容。
  initializeWifiIndicator();
  const BaseType_t indicatorCore = xPortGetCoreID() == 0 ? 1 : 0;
  if (xTaskCreatePinnedToCore(wifiIndicatorTask, "device-indicator", 3072, nullptr, 1, nullptr, indicatorCore) != pdPASS) {
    writeWifiIndicator(true);
    queueDeviceLog(DeviceLogInfo, "灯效任务建立失败，红灯保持点亮，电机控制仍可使用。");
  }
  delay(300);
  queueDeviceLog(DeviceLogInfo, "ESP32-S3 可调减速比多模式电机测试");
  queueDeviceLog(DeviceLogInfo, "请在输出轴朝下时上电，零点固定为此次上电位置。");
  queueDeviceLog(DeviceLogInfo, "默认输出轴摆幅正负七十八度；五档二十五、三十、三十五、四十、四十五转。");
  queueDeviceLog(DeviceLogInfo, "往复与回零段：按时间分配，加速三成、匀速四成、减速三成。");
  queueDeviceLog(DeviceLogInfo, "中途发送停止时先平滑制动，再按当前曲线回零。");
  queueDeviceLog(DeviceLogInfo, "发送 A、B、C、D、E 启动上方对应档位；发送 0 回零停机。");
  queueDeviceLog(DeviceLogInfo, "运行中可发送 A 至 E 选档，在下一个端点零速时应用；回零期间忽略选档。");
  queueDeviceLog(DeviceLogInfo, USE_ENB_CONTROL ? "使能控制已开启：启动前使能，回零后延迟脱机。" :
                                  "使能控制未开启，程序不改变使能端电平。");
  controlQueue = xQueueCreate(8, sizeof(ControlCommand));
  emergencyQueue = xQueueCreate(1, sizeof(ControlCommand));
  stopQueue = xQueueCreate(1, sizeof(ControlCommand));
  if (!controlQueue || !stopQueue || !emergencyQueue) {
    queueDeviceLog(DeviceLogInfo, "网络指令队列建立失败，保留串口控制，仅启用状态灯任务。");
  } else {
    configureNetwork();
  }
  publishDeviceStatus();
  {
    // 未填写无线参数时仍运行此任务，让未连接提示继续闪烁。
    const BaseType_t otherCore = xPortGetCoreID() == 0 ? 1 : 0;
    if (xTaskCreatePinnedToCore(networkTask, "device-network", 8192, nullptr, 1, nullptr, otherCore) != pdPASS) {
      networkConfigured = false;
      watchdogReady = false;
      if (networkWatchdog) { esp_task_wdt_delete_user(networkWatchdog); networkWatchdog = nullptr; }
      controlServer.stop();
      // 独立灯效任务会在未联网状态自动显示红灯闪烁。
      queueDeviceLog(DeviceLogError, "网络任务建立失败，保护未就绪，禁止启动电机。");
    }
  }
}

void loop() {
  feedMotorWatchdog();
  // 急停必须先于更新预约、串口、回零及下一脉冲检查。
  if (processEmergencyStop()) { publishDeviceStatus(); return; }
  portENTER_CRITICAL(&networkMux);
  const bool reserved = networkReservation;
  portEXIT_CRITICAL(&networkMux);
  if (reserved) {
    serviceDevicePower(otaInProgress); // 更新期间同样先唤醒，但不接收运动指令。
    publishDeviceStatus();
    // 仅在电机已经停止时才可能预约成功，暂停接收启动直到更新检查结束。
    delay(1);
    return;
  }
  // 优先处理回零命令，运动期间不要加入长延时或频繁串口打印。
  const bool commandsWaiting = (controlQueue && uxQueueMessagesWaiting(controlQueue)) ||
      (stopQueue && uxQueueMessagesWaiting(stopQueue)) || Serial.available() > 0;
  if (!serviceDevicePower(commandsWaiting)) { publishDeviceStatus(); delay(20); return; }
  processNetworkCommand();
  handleSerial();
  serviceDriverPower();
  serviceMotor();
  static uint32_t lastPublishMs = 0;
  const uint32_t nowMs = millis();
  if (static_cast<uint32_t>(nowMs - lastPublishMs) >= 25) {
    lastPublishMs = nowMs;
    publishDeviceStatus();
  }
  // 仅停止态让出处理器，运动脉冲循环维持原有时序。
  if (motionState == MotionState::Idle) delay(deviceSleeping ? 20 : 1);
}
