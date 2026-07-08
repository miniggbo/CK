/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file           : main.c
  * @brief          : Main program body
  ******************************************************************************
  * @attention
  *
  * Copyright (c) 2026 STMicroelectronics.
  * All rights reserved.
  *
  * This software is licensed under terms that can be found in the LICENSE file
  * in the root directory of this software component.
  * If no LICENSE file comes with this software, it is provided AS-IS.
  *
  ******************************************************************************
  */
/* USER CODE END Header */
/* Includes ------------------------------------------------------------------*/
#include "main.h"
#include "fatfs.h"
#include "i2c.h"
#include "quadspi.h"
#include "sdmmc.h"
#include "tim.h"
#include "usart.h"
#include "usb_otg.h"
#include "gpio.h"
/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */
#include "ds18b20.h"
#include "sensor_i2c.h"
#include "mhz19e.h"

#include <stdio.h>
#include <string.h>
#include <stdlib.h>

/* USER CODE END Includes */

/* Private typedef -----------------------------------------------------------*/
/* USER CODE BEGIN PTD */

/* USER CODE END PTD */

/* Private define ------------------------------------------------------------*/
/* USER CODE BEGIN PD */
#define ACTUATOR_PWM_MAX         1000U
#define LED_GPIO_DIAGNOSTIC_TEST 0U
#define S3_RX_BUFFER_SIZE        768U
#define RELAY_ACTIVE_LEVEL       GPIO_PIN_SET
#define RELAY_INACTIVE_LEVEL     GPIO_PIN_RESET
#define MQTT_OFFLINE_LOG_START_MS 20000U
#define OFFLINE_LOG_MAX_LINES_PER_FILE 3600U
#define CK_DEVICE_ID "CHICKEN_001"
#define CK_SERIAL_PROTO_VERSION 1U
#define KEY1_DEBOUNCE_MS 30U
#define KEY2_DEBOUNCE_MS 30U
#define CONTROL_MODE_MANUAL 0U
#define CONTROL_MODE_PRESET 1U
#define BUZZER_PWM_PERIOD 1199U
#define BUZZER_PWM_DUTY   600U
#define BUZZER_BEEP_ON_MS 180U
#define BUZZER_BEEP_OFF_MS 140U
#define BUZZER_BEEP_GAP_MS 760U

/* USER CODE END PD */

/* Private macro -------------------------------------------------------------*/
/* USER CODE BEGIN PM */

/* USER CODE END PM */

/* Private variables ---------------------------------------------------------*/

/* USER CODE BEGIN PV */
GPIO_PinState key1_last_raw_state = GPIO_PIN_SET;
GPIO_PinState key1_stable_state = GPIO_PIN_SET;
uint32_t key1_last_change_tick = 0U;
GPIO_PinState key2_last_raw_state = GPIO_PIN_SET;
GPIO_PinState key2_stable_state = GPIO_PIN_SET;
uint32_t key2_last_change_tick = 0U;
SensorI2C_Data sensor_data;
uint8_t ds18b20_ok = 0U;
int32_t ext_temp_x100 = 0;
uint32_t sensor_last_tx_tick = 0U;
char sensor_json[768];
uint8_t s3_rx_byte = 0U;
char s3_rx_buffer[S3_RX_BUFFER_SIZE];
volatile uint16_t s3_rx_index = 0U;
volatile uint8_t s3_command_ready = 0U;
uint8_t mqtt_connected = 0U;

/* UART3 transmit busy flag for non-blocking sends */
/* (no S3 non-blocking state) */
uint8_t offline_logging_active = 0U;
uint32_t mqtt_down_ms = 0U;
uint32_t offline_log_count = 0U;
uint32_t offline_log_last_tick = 0U;
uint8_t offline_log_fs_ready = 0U;
uint32_t offline_log_error_count = 0U;
uint8_t offline_log_last_error = 0U;
uint8_t offline_log_last_stage = 0U;
char offline_log_path[32] = "0:/OFFLINE/CK00000.JSL";
uint8_t offline_log_path_ready = 0U;
uint8_t offline_log_header_written = 0U;
uint32_t offline_log_file_index = 0U;
uint32_t offline_log_file_count = 0U;

uint8_t led_pwm1_percent = 0U;
uint8_t led_pwm2_percent = 0U;
uint8_t led_pwm3_percent = 0U;
uint8_t fan_pwm_percent = 0U;
uint8_t relay1_state = 0U;
uint8_t relay2_state = 0U;
uint8_t relay3_state = 0U;
uint8_t control_mode = CONTROL_MODE_MANUAL;
char active_preset_id[32] = "";
int32_t active_preset_slot = -1;
int32_t active_target_lux = 0;
uint8_t mhz19e_ok = 0U;
uint16_t co2_ppm = 0U;
uint8_t alarm_buzzer_requested = 0U;
uint8_t alarm_buzzer_silenced = 0U;
uint8_t buzzer_output_active = 0U;
uint8_t alarm_buzzer_beep_step = 0U;
uint32_t alarm_buzzer_beep_tick = 0U;

/* USER CODE END PV */

/* Private function prototypes -----------------------------------------------*/
void SystemClock_Config(void);
static void MPU_Config(void);
/* USER CODE BEGIN PFP */
static void Actuator_Init(void);
static void Actuator_SetPwmPercent(uint32_t channel, uint8_t percent);
static void Actuator_ApplyState(void);
static void S3_ProcessCommand(const char *line);
static void S3_SendWifiConfigCommand(const char *action);
static void KEY1_ProcessWifiConfigReset(void);
static void KEY2_ProcessAlarmSilence(void);
static void Buzzer_Set(uint8_t enabled);
static void AlarmBuzzer_Apply(void);
static void AlarmBuzzer_Process(void);
static uint8_t Json_ReadIntField(const char *json, const char *key, int32_t *value);
static uint8_t Json_ReadStringField(const char *json, const char *key, char *value, size_t value_size);
static uint8_t ClampPercent(int32_t value);
static void OfflineLogger_ProcessSensorLine(const char *line);
static uint8_t OfflineLogger_EnsureMounted(void);
static uint8_t OfflineLogger_SelectNextFile(void);
static uint8_t OfflineLogger_WriteFileHeader(void);
static void OfflineLogger_SetError(uint8_t stage, FRESULT result);

/* USER CODE END PFP */

/* Private user code ---------------------------------------------------------*/
/* USER CODE BEGIN 0 */
static uint8_t ClampPercent(int32_t value)
{
  if (value < 0)
  {
    return 0U;
  }
  if (value > 100)
  {
    return 100U;
  }
  return (uint8_t)value;
}

static void Actuator_SetPwmPercent(uint32_t channel, uint8_t percent)
{
  uint32_t duty = ((uint32_t)percent * ACTUATOR_PWM_MAX) / 100U;
  __HAL_TIM_SET_COMPARE(&htim3, channel, duty);
}

static void Actuator_ApplyState(void)
{
  Actuator_SetPwmPercent(TIM_CHANNEL_1, led_pwm1_percent);
  Actuator_SetPwmPercent(TIM_CHANNEL_2, led_pwm2_percent);
  Actuator_SetPwmPercent(TIM_CHANNEL_3, led_pwm3_percent);
  Actuator_SetPwmPercent(TIM_CHANNEL_4, fan_pwm_percent);

  HAL_GPIO_WritePin(RELAY1_CTRL_GPIO_Port, RELAY1_CTRL_Pin, relay1_state ? RELAY_ACTIVE_LEVEL : RELAY_INACTIVE_LEVEL);
  HAL_GPIO_WritePin(RELAY2_CTRL_GPIO_Port, RELAY2_CTRL_Pin, relay2_state ? RELAY_ACTIVE_LEVEL : RELAY_INACTIVE_LEVEL);
  HAL_GPIO_WritePin(RELAY3_CTRL_GPIO_Port, RELAY3_CTRL_Pin, relay3_state ? RELAY_ACTIVE_LEVEL : RELAY_INACTIVE_LEVEL);
}

static void Actuator_Init(void)
{
  if (HAL_TIM_PWM_Start(&htim3, TIM_CHANNEL_1) != HAL_OK)
  {
    Error_Handler();
  }
  if (HAL_TIM_PWM_Start(&htim3, TIM_CHANNEL_2) != HAL_OK)
  {
    Error_Handler();
  }
  if (HAL_TIM_PWM_Start(&htim3, TIM_CHANNEL_3) != HAL_OK)
  {
    Error_Handler();
  }
  if (HAL_TIM_PWM_Start(&htim3, TIM_CHANNEL_4) != HAL_OK)
  {
    Error_Handler();
  }
  Actuator_ApplyState();
}

static void Buzzer_Set(uint8_t enabled)
{
  if (enabled != 0U)
  {
    if (buzzer_output_active == 0U)
    {
      __HAL_TIM_SET_AUTORELOAD(&htim1, BUZZER_PWM_PERIOD);
      __HAL_TIM_SET_COMPARE(&htim1, TIM_CHANNEL_1, BUZZER_PWM_DUTY);
      if (HAL_TIM_PWM_Start(&htim1, TIM_CHANNEL_1) != HAL_OK)
      {
        Error_Handler();
      }
      buzzer_output_active = 1U;
    }
    return;
  }

  if (buzzer_output_active != 0U)
  {
    __HAL_TIM_SET_COMPARE(&htim1, TIM_CHANNEL_1, 0U);
    if (HAL_TIM_PWM_Stop(&htim1, TIM_CHANNEL_1) != HAL_OK)
    {
      Error_Handler();
    }
    buzzer_output_active = 0U;
  }
}

static void AlarmBuzzer_Apply(void)
{
  if ((alarm_buzzer_requested == 0U) || (alarm_buzzer_silenced != 0U))
  {
    Buzzer_Set(0U);
    alarm_buzzer_beep_step = 0U;
    alarm_buzzer_beep_tick = HAL_GetTick();
    return;
  }

  alarm_buzzer_beep_step = 0U;
  alarm_buzzer_beep_tick = HAL_GetTick();
  Buzzer_Set(1U);
}

static void AlarmBuzzer_Process(void)
{
  uint32_t duration = BUZZER_BEEP_ON_MS;
  uint32_t now = HAL_GetTick();

  if ((alarm_buzzer_requested == 0U) || (alarm_buzzer_silenced != 0U))
  {
    Buzzer_Set(0U);
    return;
  }

  switch (alarm_buzzer_beep_step)
  {
    case 0U:
    case 2U:
    case 4U:
      duration = BUZZER_BEEP_ON_MS;
      break;
    case 1U:
    case 3U:
      duration = BUZZER_BEEP_OFF_MS;
      break;
    default:
      duration = BUZZER_BEEP_GAP_MS;
      break;
  }

  if ((now - alarm_buzzer_beep_tick) < duration)
  {
    return;
  }

  alarm_buzzer_beep_tick = now;
  alarm_buzzer_beep_step++;
  if (alarm_buzzer_beep_step > 5U)
  {
    alarm_buzzer_beep_step = 0U;
  }

  Buzzer_Set((alarm_buzzer_beep_step == 0U) ||
             (alarm_buzzer_beep_step == 2U) ||
             (alarm_buzzer_beep_step == 4U));
}

static uint8_t Json_ReadIntField(const char *json, const char *key, int32_t *value)
{
  const size_t key_len = strlen(key);
  const char *pos = json;

  while ((pos = strstr(pos, key)) != NULL)
  {
    pos += key_len;
    while ((*pos == ' ') || (*pos == '\t'))
    {
      pos++;
    }

    if (*pos != ':')
    {
      continue;
    }

    pos++;
    while ((*pos == ' ') || (*pos == '\t') || (*pos == '"'))
    {
      pos++;
    }

    if (strncmp(pos, "true", 4U) == 0)
    {
      *value = 1;
      return 1U;
    }
    if (strncmp(pos, "false", 5U) == 0)
    {
      *value = 0;
      return 1U;
    }

    char *end = NULL;
    long parsed = strtol(pos, &end, 10);
    if (end == pos)
    {
      continue;
    }

    *value = (int32_t)parsed;
    return 1U;
  }

  return 0U;
}

static uint8_t Json_ReadStringField(const char *json, const char *key, char *value, size_t value_size)
{
  const size_t key_len = strlen(key);
  const char *pos = json;

  if ((value == NULL) || (value_size == 0U))
  {
    return 0U;
  }

  while ((pos = strstr(pos, key)) != NULL)
  {
    size_t index = 0U;
    pos += key_len;
    while ((*pos == ' ') || (*pos == '\t'))
    {
      pos++;
    }

    if (*pos != ':')
    {
      continue;
    }

    pos++;
    while ((*pos == ' ') || (*pos == '\t'))
    {
      pos++;
    }

    if (*pos != '"')
    {
      continue;
    }

    pos++;
    while ((*pos != '\0') && (*pos != '"') && (index + 1U < value_size))
    {
      value[index++] = *pos++;
    }
    value[index] = '\0';

    return index > 0U ? 1U : 0U;
  }

  return 0U;
}

static void S3_ProcessCommand(const char *line)
{
  int32_t value = 0;
  char run_mode[16] = {0};
  char preset_id[32] = {0};
  uint8_t has_run_mode = 0U;
  uint8_t has_actuator_command = 0U;
  uint8_t is_preset_command = 0U;

  if (strstr(line, "\"type\":\"mqtt_status\"") != NULL)
  {
    if (Json_ReadIntField(line, "\"mqtt_connected\"", &value))
    {
      mqtt_connected = value ? 1U : 0U;
    }
    if (Json_ReadIntField(line, "\"mqtt_down_ms\"", &value))
    {
      mqtt_down_ms = value > 0 ? (uint32_t)value : 0U;
    }
    if (Json_ReadIntField(line, "\"offline_logging\"", &value))
    {
      uint8_t next_offline_logging = value ? 1U : 0U;
      if ((offline_logging_active == 0U) && (next_offline_logging != 0U))
      {
        offline_log_path_ready = 0U;
        offline_log_header_written = 0U;
        offline_log_file_count = 0U;
      }
      offline_logging_active = next_offline_logging;
    }

    if (mqtt_connected != 0U)
    {
      offline_logging_active = 0U;
      mqtt_down_ms = 0U;
      offline_log_path_ready = 0U;
      offline_log_header_written = 0U;
      offline_log_file_count = 0U;
    }

    HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
    return;
  }

  has_run_mode = Json_ReadStringField(line, "\"run_mode\"", run_mode, sizeof(run_mode));

  if ((strstr(line, "\"command_type\":\"alarm_buzzer\"") != NULL) ||
      (strstr(line, "\"command_type\" : \"alarm_buzzer\"") != NULL))
  {
    if (Json_ReadIntField(line, "\"alarm_active\"", &value))
    {
      alarm_buzzer_requested = value ? 1U : 0U;
      alarm_buzzer_silenced = 0U;
      AlarmBuzzer_Apply();
    }
    HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
    return;
  }

  is_preset_command = (strstr(line, "\"command_type\":\"preset_control\"") != NULL) ||
                      (strstr(line, "\"command_type\" : \"preset_control\"") != NULL) ||
                      ((has_run_mode != 0U) && (strcmp(run_mode, "preset") == 0));
  has_actuator_command = (strstr(line, "\"fan_pwm\"") != NULL) ||
                         (strstr(line, "\"led_pwm1\"") != NULL) ||
                         (strstr(line, "\"led_pwm2\"") != NULL) ||
                         (strstr(line, "\"led_pwm3\"") != NULL) ||
                         (strstr(line, "\"relay1\"") != NULL) ||
                         (strstr(line, "\"relay2\"") != NULL) ||
                         (strstr(line, "\"relay3\"") != NULL);

  if (has_run_mode != 0U)
  {
    if (strcmp(run_mode, "preset") == 0)
    {
      control_mode = CONTROL_MODE_PRESET;
      if (Json_ReadStringField(line, "\"preset_id\"", preset_id, sizeof(preset_id)))
      {
        snprintf(active_preset_id, sizeof(active_preset_id), "%s", preset_id);
      }
      if (Json_ReadIntField(line, "\"preset_slot\"", &value))
      {
        active_preset_slot = value;
      }
      if (Json_ReadIntField(line, "\"target_lux\"", &value))
      {
        active_target_lux = value;
      }
    }
    else if ((strcmp(run_mode, "manual") == 0) || (strcmp(run_mode, "auto") == 0))
    {
      control_mode = CONTROL_MODE_MANUAL;
      active_preset_id[0] = '\0';
      active_preset_slot = -1;
      active_target_lux = 0;
    }
  }

  if ((control_mode == CONTROL_MODE_PRESET) && (has_actuator_command != 0U) && (is_preset_command == 0U))
  {
    HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
    return;
  }

  if (Json_ReadIntField(line, "\"fan_pwm\"", &value))
  {
    fan_pwm_percent = ClampPercent(value);
  }
  if (Json_ReadIntField(line, "\"led_pwm1\"", &value))
  {
    led_pwm1_percent = ClampPercent(value);
  }
  if (Json_ReadIntField(line, "\"led_pwm2\"", &value))
  {
    led_pwm2_percent = ClampPercent(value);
  }
  if (Json_ReadIntField(line, "\"led_pwm3\"", &value))
  {
    led_pwm3_percent = ClampPercent(value);
  }
  if (Json_ReadIntField(line, "\"relay1\"", &value))
  {
    relay1_state = value ? 1U : 0U;
  }
  if (Json_ReadIntField(line, "\"relay2\"", &value))
  {
    relay2_state = value ? 1U : 0U;
  }
  if (Json_ReadIntField(line, "\"relay3\"", &value))
  {
    relay3_state = value ? 1U : 0U;
  }

  Actuator_ApplyState();
  HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
}

static void S3_SendWifiConfigCommand(const char *action)
{
  char command[80];
  int len = snprintf(command, sizeof(command),
                     "{\"type\":\"wifi_config\",\"action\":\"%s\"}\r\n",
                     action);

  if ((len > 0) && (len < (int)sizeof(command)))
  {
    /* Critical command: send synchronously to guarantee delivery */
    HAL_UART_Transmit(&huart3, (uint8_t *)command, (uint16_t)len, 500U);
  }
}

/* restored synchronous transmit behavior; non-blocking helper removed */

static void KEY1_ProcessWifiConfigReset(void)
{
  GPIO_PinState raw_state = HAL_GPIO_ReadPin(KEY1_GPIO_Port, KEY1_Pin);
  uint32_t now = HAL_GetTick();

  if (raw_state != key1_last_raw_state)
  {
    key1_last_raw_state = raw_state;
    key1_last_change_tick = now;
  }

  if ((now - key1_last_change_tick) < KEY1_DEBOUNCE_MS)
  {
    return;
  }

  if (raw_state != key1_stable_state)
  {
    key1_stable_state = raw_state;
    if (key1_stable_state == GPIO_PIN_RESET)
    {
      S3_SendWifiConfigCommand("reset");
      HAL_GPIO_TogglePin(GPIOA, LED_USER1_Pin);
      HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
    }
  }
}

static void KEY2_ProcessAlarmSilence(void)
{
  GPIO_PinState raw_state = HAL_GPIO_ReadPin(KEY2_GPIO_Port, KEY2_Pin);
  uint32_t now = HAL_GetTick();

  if (raw_state != key2_last_raw_state)
  {
    key2_last_raw_state = raw_state;
    key2_last_change_tick = now;
  }

  if ((now - key2_last_change_tick) < KEY2_DEBOUNCE_MS)
  {
    return;
  }

  if (raw_state != key2_stable_state)
  {
    key2_stable_state = raw_state;
    if (key2_stable_state == GPIO_PIN_RESET)
    {
      alarm_buzzer_silenced = 1U;
      AlarmBuzzer_Apply();
      HAL_GPIO_TogglePin(GPIOA, LED_USER3_Pin);
    }
  }
}

static void OfflineLogger_ProcessSensorLine(const char *line)
{
  UINT bytes_written = 0U;
  UINT expected_bytes = (UINT)strlen(line);
  FRESULT result;

  if (offline_logging_active == 0U)
  {
    return;
  }

  if ((HAL_GetTick() - offline_log_last_tick) < 1000U)
  {
    return;
  }

  offline_log_last_tick = HAL_GetTick();

  if (OfflineLogger_EnsureMounted() == 0U)
  {
    offline_log_error_count++;
    return;
  }

  if ((offline_log_path_ready == 0U) || (offline_log_file_count >= OFFLINE_LOG_MAX_LINES_PER_FILE))
  {
    if (OfflineLogger_SelectNextFile() == 0U)
    {
      offline_log_error_count++;
      return;
    }
  }

  result = f_open(&SDFile, offline_log_path, FA_WRITE | FA_OPEN_APPEND);
  if (result != FR_OK)
  {
    OfflineLogger_SetError(3U, result);
    offline_log_error_count++;
    return;
  }

  if ((offline_log_header_written == 0U) && (OfflineLogger_WriteFileHeader() == 0U))
  {
    offline_log_error_count++;
    f_close(&SDFile);
    return;
  }

  result = f_write(&SDFile, line, expected_bytes, &bytes_written);
  if ((result == FR_OK) && (bytes_written == expected_bytes))
  {
    result = f_sync(&SDFile);
    if (result == FR_OK)
    {
      offline_log_count++;
      offline_log_file_count++;
      offline_log_last_error = 0U;
      offline_log_last_stage = 0U;
    }
    else
    {
      OfflineLogger_SetError(5U, result);
      offline_log_error_count++;
    }
  }
  else
  {
    OfflineLogger_SetError(4U, result);
    offline_log_error_count++;
  }

  f_close(&SDFile);
}

static uint8_t OfflineLogger_EnsureMounted(void)
{
  FRESULT result;

  if (offline_log_fs_ready != 0U)
  {
    if (offline_log_path_ready != 0U)
    {
      return 1U;
    }
    return OfflineLogger_SelectNextFile();
  }

  if (retSD != 0U)
  {
    offline_log_last_stage = 1U;
    offline_log_last_error = retSD;
    return 0U;
  }

  result = f_mount(&SDFatFS, SDPath, 1U);
  if (result != FR_OK)
  {
    OfflineLogger_SetError(1U, result);
    return 0U;
  }

  result = f_mkdir("0:/OFFLINE");
  if ((result != FR_OK) && (result != FR_EXIST))
  {
    OfflineLogger_SetError(2U, result);
    return 0U;
  }

  offline_log_fs_ready = 1U;
  offline_log_last_error = 0U;
  offline_log_last_stage = 0U;
  return OfflineLogger_SelectNextFile();
}

static uint8_t OfflineLogger_SelectNextFile(void)
{
  FILINFO info;
  FRESULT result;
  char candidate[32];
  uint32_t index = offline_log_file_index + 1U;

  if (index == 0U)
  {
    index = 1U;
  }

  for (uint32_t checked = 0U; checked < 99999U; checked++)
  {
    if (index > 99999U)
    {
      index = 1U;
    }

    snprintf(candidate, sizeof(candidate), "0:/OFFLINE/CK%05lu.JSL", (unsigned long)index);
    result = f_stat(candidate, &info);
    if (result == FR_NO_FILE)
    {
      strncpy(offline_log_path, candidate, sizeof(offline_log_path) - 1U);
      offline_log_path[sizeof(offline_log_path) - 1U] = '\0';
      offline_log_file_index = index;
      offline_log_file_count = 0U;
      offline_log_header_written = 0U;
      offline_log_path_ready = 1U;
      offline_log_last_error = 0U;
      offline_log_last_stage = 0U;
      return 1U;
    }

    if (result != FR_OK)
    {
      OfflineLogger_SetError(6U, result);
      return 0U;
    }

    index++;
  }

  OfflineLogger_SetError(6U, FR_DENIED);
  return 0U;
}

static uint8_t OfflineLogger_WriteFileHeader(void)
{
  char header[160];
  UINT bytes_written = 0U;
  int len = snprintf(header, sizeof(header),
                     "{\"type\":\"offline_header\",\"proto\":%u,"
                     "\"device_id\":\"%s\",\"file_index\":%lu,"
                     "\"record_type\":\"telemetry\"}\r\n",
                     (unsigned int)CK_SERIAL_PROTO_VERSION,
                     CK_DEVICE_ID,
                     (unsigned long)offline_log_file_index);

  if ((len <= 0) || (len >= (int)sizeof(header)))
  {
    OfflineLogger_SetError(7U, FR_INVALID_OBJECT);
    return 0U;
  }

  FRESULT result = f_write(&SDFile, header, (UINT)len, &bytes_written);
  if ((result != FR_OK) || (bytes_written != (UINT)len))
  {
    OfflineLogger_SetError(7U, result);
    return 0U;
  }

  offline_log_header_written = 1U;
  return 1U;
}

static void OfflineLogger_SetError(uint8_t stage, FRESULT result)
{
  offline_log_last_stage = stage;
  offline_log_last_error = (uint8_t)result;

  if ((stage == 1U) || (result == FR_DISK_ERR) || (result == FR_NOT_READY))
  {
    offline_log_fs_ready = 0U;
  }
}

void HAL_UART_RxCpltCallback(UART_HandleTypeDef *huart)
{
  if (huart->Instance == USART3)
  {
    if (s3_rx_byte == '\n')
    {
      if (s3_rx_index < S3_RX_BUFFER_SIZE)
      {
        s3_rx_buffer[s3_rx_index] = '\0';
      }
      s3_rx_index = 0U;
      s3_command_ready = 1U;
    }
    else if (s3_rx_byte != '\r')
    {
      if (s3_rx_index < (S3_RX_BUFFER_SIZE - 1U))
      {
        s3_rx_buffer[s3_rx_index++] = (char)s3_rx_byte;
      }
      else
      {
        s3_rx_index = 0U;
      }
    }

    HAL_UART_Receive_IT(&huart3, &s3_rx_byte, 1U);
  }
}

/* USER CODE END 0 */

/**
  * @brief  The application entry point.
  * @retval int
  */
int main(void)
{

  /* USER CODE BEGIN 1 */

  /* USER CODE END 1 */

  /* MPU Configuration--------------------------------------------------------*/
  MPU_Config();

  /* MCU Configuration--------------------------------------------------------*/

  /* Reset of all peripherals, Initializes the Flash interface and the Systick. */
  HAL_Init();

  /* USER CODE BEGIN Init */

  /* USER CODE END Init */

  /* Configure the system clock */
  SystemClock_Config();

  /* USER CODE BEGIN SysInit */

  /* USER CODE END SysInit */

  /* Initialize all configured peripherals */
  MX_GPIO_Init();
  MX_I2C1_Init();
  MX_QUADSPI_Init();
  MX_TIM3_Init();
  MX_USART1_UART_Init();
  MX_USB_OTG_FS_PCD_Init();
  MX_SDMMC2_SD_Init();
  MX_TIM1_Init();
  MX_USART3_UART_Init();
  MX_UART4_Init();
  MX_USART2_UART_Init();
  MX_FATFS_Init();
  /* USER CODE BEGIN 2 */
  key1_last_raw_state = HAL_GPIO_ReadPin(KEY1_GPIO_Port, KEY1_Pin);
  key1_stable_state = key1_last_raw_state;
  key1_last_change_tick = HAL_GetTick();
  key2_last_raw_state = HAL_GPIO_ReadPin(KEY2_GPIO_Port, KEY2_Pin);
  key2_stable_state = key2_last_raw_state;
  key2_last_change_tick = HAL_GetTick();
  DS18B20_Init();
  SensorI2C_Init(&hi2c1);
  MHZ19E_Init(&huart4);
  Actuator_Init();
  HAL_UART_Receive_IT(&huart3, &s3_rx_byte, 1U);

  /* USER CODE END 2 */

  /* Infinite loop */
  /* USER CODE BEGIN WHILE */
  while (1)
  {
    if (s3_command_ready != 0U)
    {
      char command_copy[S3_RX_BUFFER_SIZE];
      __disable_irq();
      strncpy(command_copy, s3_rx_buffer, sizeof(command_copy) - 1U);
      command_copy[sizeof(command_copy) - 1U] = '\0';
      s3_command_ready = 0U;
      __enable_irq();

      S3_ProcessCommand(command_copy);
    }

    if ((HAL_GetTick() - sensor_last_tx_tick) >= 1000U)
    {
      sensor_last_tx_tick = HAL_GetTick();
      SensorI2C_ReadAll(&hi2c1, &sensor_data);
      ds18b20_ok = DS18B20_ReadTemperature(&ext_temp_x100);
      mhz19e_ok = MHZ19E_ReadCO2(&huart4, &co2_ppm);

      int len = snprintf(sensor_json, sizeof(sensor_json),
                         "{\"type\":\"telemetry\",\"proto\":%u,"
                         "\"bh1750_ok\":%u,\"lux_x10\":%lu,"
                         "\"sht31_ok\":%u,\"temp_x100\":%ld,\"humi_x100\":%lu,"
                         "\"bmp280_ok\":%u,\"bmp_temp_x100\":%ld,\"press_pa\":%lu,"
                         "\"ds18b20_ok\":%u,\"ext_temp_x100\":%ld,"
                         "\"co2\":%u,\"nh3\":null,"
                         "\"led_pwm1\":%u,\"led_pwm2\":%u,\"led_pwm3\":%u,\"fan_pwm\":%u,"
                         "\"relay1\":%u,\"relay2\":%u,\"relay3\":%u,"
                         "\"mqtt_connected\":%u,\"offline_logging\":%u,\"mqtt_down_ms\":%lu,"
                         "\"tf_ready\":%u,\"tf_count\":%lu,\"tf_errors\":%lu,"
                         "\"tf_stage\":%u,\"tf_err\":%u,"
                         "\"tf_file\":%lu,\"tf_file_count\":%lu,"
                         "\"run_mode\":\"%s\",\"preset_id\":\"%s\","
                         "\"preset_slot\":%ld,\"target_lux\":%ld,"
                         "\"alarm_buzzer_requested\":%u,"
                         "\"alarm_buzzer_silenced\":%u,"
                         "\"alarm_buzzer_output\":%u}\r\n",
                         (unsigned int)CK_SERIAL_PROTO_VERSION,
                         (unsigned int)sensor_data.bh1750_ok,
                         (unsigned long)sensor_data.lux_x10,
                         (unsigned int)sensor_data.sht31_ok,
                         (long)sensor_data.sht31_temp_x100,
                         (unsigned long)sensor_data.sht31_humi_x100,
                         (unsigned int)sensor_data.bmp280_ok,
                         (long)sensor_data.bmp280_temp_x100,
                         (unsigned long)sensor_data.bmp280_press_pa,
                         (unsigned int)ds18b20_ok,
                         (long)ext_temp_x100,
                         (unsigned int)co2_ppm,
                         (unsigned int)led_pwm1_percent,
                         (unsigned int)led_pwm2_percent,
                         (unsigned int)led_pwm3_percent,
                         (unsigned int)fan_pwm_percent,
                         (unsigned int)relay1_state,
                         (unsigned int)relay2_state,
                         (unsigned int)relay3_state,
                         (unsigned int)mqtt_connected,
                         (unsigned int)offline_logging_active,
                         (unsigned long)mqtt_down_ms,
                         (unsigned int)offline_log_fs_ready,
                         (unsigned long)offline_log_count,
                         (unsigned long)offline_log_error_count,
                         (unsigned int)offline_log_last_stage,
                         (unsigned int)offline_log_last_error,
                         (unsigned long)offline_log_file_index,
                         (unsigned long)offline_log_file_count,
                         control_mode == CONTROL_MODE_PRESET ? "preset" : "manual",
                         active_preset_id,
                         (long)active_preset_slot,
                         (long)active_target_lux,
                         (unsigned int)alarm_buzzer_requested,
                         (unsigned int)alarm_buzzer_silenced,
                         (unsigned int)buzzer_output_active);

      if ((len > 0) && (len < (int)sizeof(sensor_json)))
      {
        HAL_UART_Transmit(&huart3, (uint8_t *)sensor_json, (uint16_t)len, 100U);
        OfflineLogger_ProcessSensorLine(sensor_json);
        HAL_GPIO_TogglePin(GPIOA, LED_USER2_Pin);
      }
    }

    KEY1_ProcessWifiConfigReset();
    KEY2_ProcessAlarmSilence();
    AlarmBuzzer_Process();

    HAL_Delay(10);

    /* USER CODE END WHILE */

    /* USER CODE BEGIN 3 */
  }
  /* USER CODE END 3 */
}

/**
  * @brief System Clock Configuration
  * @retval None
  */
void SystemClock_Config(void)
{
  RCC_OscInitTypeDef RCC_OscInitStruct = {0};
  RCC_ClkInitTypeDef RCC_ClkInitStruct = {0};

  /** Supply configuration update enable
  */
  HAL_PWREx_ConfigSupply(PWR_LDO_SUPPLY);

  /** Configure the main internal regulator output voltage
  */
  __HAL_PWR_VOLTAGESCALING_CONFIG(PWR_REGULATOR_VOLTAGE_SCALE0);

  while(!__HAL_PWR_GET_FLAG(PWR_FLAG_VOSRDY)) {}

  /** Initializes the RCC Oscillators according to the specified parameters
  * in the RCC_OscInitTypeDef structure.
  */
  RCC_OscInitStruct.OscillatorType = RCC_OSCILLATORTYPE_HSE;
  RCC_OscInitStruct.HSEState = RCC_HSE_ON;
  RCC_OscInitStruct.PLL.PLLState = RCC_PLL_ON;
  RCC_OscInitStruct.PLL.PLLSource = RCC_PLLSOURCE_HSE;
  RCC_OscInitStruct.PLL.PLLM = 5;
  RCC_OscInitStruct.PLL.PLLN = 192;
  RCC_OscInitStruct.PLL.PLLP = 2;
  RCC_OscInitStruct.PLL.PLLQ = 20;
  RCC_OscInitStruct.PLL.PLLR = 5;
  RCC_OscInitStruct.PLL.PLLRGE = RCC_PLL1VCIRANGE_2;
  RCC_OscInitStruct.PLL.PLLVCOSEL = RCC_PLL1VCOWIDE;
  RCC_OscInitStruct.PLL.PLLFRACN = 0;
  if (HAL_RCC_OscConfig(&RCC_OscInitStruct) != HAL_OK)
  {
    Error_Handler();
  }

  /** Initializes the CPU, AHB and APB buses clocks
  */
  RCC_ClkInitStruct.ClockType = RCC_CLOCKTYPE_HCLK|RCC_CLOCKTYPE_SYSCLK
                              |RCC_CLOCKTYPE_PCLK1|RCC_CLOCKTYPE_PCLK2
                              |RCC_CLOCKTYPE_D3PCLK1|RCC_CLOCKTYPE_D1PCLK1;
  RCC_ClkInitStruct.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
  RCC_ClkInitStruct.SYSCLKDivider = RCC_SYSCLK_DIV1;
  RCC_ClkInitStruct.AHBCLKDivider = RCC_HCLK_DIV2;
  RCC_ClkInitStruct.APB3CLKDivider = RCC_APB3_DIV2;
  RCC_ClkInitStruct.APB1CLKDivider = RCC_APB1_DIV2;
  RCC_ClkInitStruct.APB2CLKDivider = RCC_APB2_DIV2;
  RCC_ClkInitStruct.APB4CLKDivider = RCC_APB4_DIV2;

  if (HAL_RCC_ClockConfig(&RCC_ClkInitStruct, FLASH_LATENCY_4) != HAL_OK)
  {
    Error_Handler();
  }
}

/* USER CODE BEGIN 4 */

/* USER CODE END 4 */

 /* MPU Configuration */

void MPU_Config(void)
{
  MPU_Region_InitTypeDef MPU_InitStruct = {0};

  /* Disables the MPU */
  HAL_MPU_Disable();

  /** Initializes and configures the Region and the memory to be protected
  */
  MPU_InitStruct.Enable = MPU_REGION_ENABLE;
  MPU_InitStruct.Number = MPU_REGION_NUMBER0;
  MPU_InitStruct.BaseAddress = 0x0;
  MPU_InitStruct.Size = MPU_REGION_SIZE_4GB;
  MPU_InitStruct.SubRegionDisable = 0x87;
  MPU_InitStruct.TypeExtField = MPU_TEX_LEVEL0;
  MPU_InitStruct.AccessPermission = MPU_REGION_NO_ACCESS;
  MPU_InitStruct.DisableExec = MPU_INSTRUCTION_ACCESS_DISABLE;
  MPU_InitStruct.IsShareable = MPU_ACCESS_SHAREABLE;
  MPU_InitStruct.IsCacheable = MPU_ACCESS_NOT_CACHEABLE;
  MPU_InitStruct.IsBufferable = MPU_ACCESS_NOT_BUFFERABLE;

  HAL_MPU_ConfigRegion(&MPU_InitStruct);
  /* Enables the MPU */
  HAL_MPU_Enable(MPU_PRIVILEGED_DEFAULT);

}

/**
  * @brief  Period elapsed callback in non blocking mode
  * @note   This function is called  when TIM6 interrupt took place, inside
  * HAL_TIM_IRQHandler(). It makes a direct call to HAL_IncTick() to increment
  * a global variable "uwTick" used as application time base.
  * @param  htim : TIM handle
  * @retval None
  */
void HAL_TIM_PeriodElapsedCallback(TIM_HandleTypeDef *htim)
{
  /* USER CODE BEGIN Callback 0 */

  /* USER CODE END Callback 0 */
  if (htim->Instance == TIM6)
  {
    HAL_IncTick();
  }
  /* USER CODE BEGIN Callback 1 */

  /* USER CODE END Callback 1 */
}

/**
  * @brief  This function is executed in case of error occurrence.
  * @retval None
  */
void Error_Handler(void)
{
  /* USER CODE BEGIN Error_Handler_Debug */
  /* User can add his own implementation to report the HAL error return state */
  __disable_irq();
  while (1)
  {
  }
  /* USER CODE END Error_Handler_Debug */
}
#ifdef USE_FULL_ASSERT
/**
  * @brief  Reports the name of the source file and the source line number
  *         where the assert_param error has occurred.
  * @param  file: pointer to the source file name
  * @param  line: assert_param error line source number
  * @retval None
  */
void assert_failed(uint8_t *file, uint32_t line)
{
  /* USER CODE BEGIN 6 */
  /* User can add his own implementation to report the file name and line number,
     ex: printf("Wrong parameters value: file %s on line %d\r\n", file, line) */
  /* USER CODE END 6 */
}
#endif /* USE_FULL_ASSERT */
