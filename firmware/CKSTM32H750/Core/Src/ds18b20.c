/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    ds18b20.c
  * @brief   DS18B20 OneWire temperature reader.
  ******************************************************************************
  */
/* USER CODE END Header */

#include "ds18b20.h"

#define DS18B20_CMD_SKIP_ROM          0xCCU
#define DS18B20_CMD_CONVERT_T         0x44U
#define DS18B20_CMD_READ_SCRATCHPAD   0xBEU
#define DS18B20_CONVERT_TIME_MS       750U

static uint32_t conversion_start_ms = 0U;
static uint8_t conversion_pending = 0U;

static void delay_us(uint32_t us)
{
  uint32_t ticks = (SystemCoreClock / 1000000U) * us;
  uint32_t start = DWT->CYCCNT;

  while ((DWT->CYCCNT - start) < ticks)
  {
  }
}

static void bus_release(void)
{
  HAL_GPIO_WritePin(DS18B20_DQ_GPIO_Port, DS18B20_DQ_Pin, GPIO_PIN_SET);
}

static void bus_low(void)
{
  HAL_GPIO_WritePin(DS18B20_DQ_GPIO_Port, DS18B20_DQ_Pin, GPIO_PIN_RESET);
}

static uint8_t reset_pulse(void)
{
  uint8_t presence;

  bus_low();
  delay_us(480U);
  bus_release();
  delay_us(70U);
  presence = (HAL_GPIO_ReadPin(DS18B20_DQ_GPIO_Port, DS18B20_DQ_Pin) == GPIO_PIN_RESET) ? 1U : 0U;
  delay_us(410U);

  return presence;
}

static void write_bit(uint8_t bit)
{
  if (bit != 0U)
  {
    bus_low();
    delay_us(6U);
    bus_release();
    delay_us(64U);
  }
  else
  {
    bus_low();
    delay_us(60U);
    bus_release();
    delay_us(10U);
  }
}

static uint8_t read_bit(void)
{
  uint8_t bit;

  bus_low();
  delay_us(6U);
  bus_release();
  delay_us(9U);
  bit = (HAL_GPIO_ReadPin(DS18B20_DQ_GPIO_Port, DS18B20_DQ_Pin) == GPIO_PIN_SET) ? 1U : 0U;
  delay_us(55U);

  return bit;
}

static void write_byte(uint8_t value)
{
  for (uint8_t i = 0U; i < 8U; i++)
  {
    write_bit((value >> i) & 0x01U);
  }
}

static uint8_t read_byte(void)
{
  uint8_t value = 0U;

  for (uint8_t i = 0U; i < 8U; i++)
  {
    value |= (uint8_t)(read_bit() << i);
  }

  return value;
}

static uint8_t crc8(const uint8_t *data, uint8_t len)
{
  uint8_t crc = 0U;

  for (uint8_t i = 0U; i < len; i++)
  {
    uint8_t inbyte = data[i];
    for (uint8_t bit = 0U; bit < 8U; bit++)
    {
      uint8_t mix = (crc ^ inbyte) & 0x01U;
      crc >>= 1;
      if (mix != 0U)
      {
        crc ^= 0x8CU;
      }
      inbyte >>= 1;
    }
  }

  return crc;
}

static uint8_t start_conversion(void)
{
  if (reset_pulse() == 0U)
  {
    conversion_pending = 0U;
    return 0U;
  }

  write_byte(DS18B20_CMD_SKIP_ROM);
  write_byte(DS18B20_CMD_CONVERT_T);
  conversion_start_ms = HAL_GetTick();
  conversion_pending = 1U;

  return 1U;
}

void DS18B20_Init(void)
{
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CYCCNT = 0U;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;

  bus_release();
  (void)start_conversion();
}

uint8_t DS18B20_ReadTemperature(int32_t *temp_x100)
{
  uint8_t scratchpad[9];

  if (conversion_pending == 0U)
  {
    (void)start_conversion();
    return 0U;
  }

  if ((HAL_GetTick() - conversion_start_ms) < DS18B20_CONVERT_TIME_MS)
  {
    return 0U;
  }

  if (reset_pulse() == 0U)
  {
    conversion_pending = 0U;
    return 0U;
  }

  write_byte(DS18B20_CMD_SKIP_ROM);
  write_byte(DS18B20_CMD_READ_SCRATCHPAD);

  for (uint8_t i = 0U; i < sizeof(scratchpad); i++)
  {
    scratchpad[i] = read_byte();
  }

  if (crc8(scratchpad, 8U) != scratchpad[8])
  {
    (void)start_conversion();
    return 0U;
  }

  int16_t raw = (int16_t)(((uint16_t)scratchpad[1] << 8) | scratchpad[0]);
  *temp_x100 = ((int32_t)raw * 625) / 100;

  (void)start_conversion();
  return 1U;
}
