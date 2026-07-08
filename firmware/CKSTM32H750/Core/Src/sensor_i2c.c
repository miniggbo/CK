/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    sensor_i2c.c
  * @brief   I2C sensor acquisition for BH1750, SHT31 and BMP280.
  ******************************************************************************
  */
/* USER CODE END Header */

#include "sensor_i2c.h"

#include <string.h>

#define SENSOR_I2C_TIMEOUT_MS        100U

#define BH1750_ADDR_LOW              (0x23U << 1)
#define BH1750_ADDR_HIGH             (0x5CU << 1)
#define BH1750_POWER_ON              0x01U
#define BH1750_RESET                 0x07U
#define BH1750_ONE_HIGH_RES_MODE     0x20U
#define BH1750_CONVERSION_MS         180U

#define SHT31_ADDR                   (0x44U << 1)
#define SHT31_CMD_SINGLE_HIGH_MSB    0x24U
#define SHT31_CMD_SINGLE_HIGH_LSB    0x00U

#define BMP280_ADDR_LOW              (0x76U << 1)
#define BMP280_ADDR_HIGH             (0x77U << 1)
#define BMP280_REG_CALIB             0x88U
#define BMP280_REG_ID                0xD0U
#define BMP280_REG_CTRL_MEAS         0xF4U
#define BMP280_REG_CONFIG            0xF5U
#define BMP280_REG_PRESS_MSB         0xF7U
#define BMP280_CHIP_ID               0x58U

typedef struct
{
  uint16_t dig_T1;
  int16_t dig_T2;
  int16_t dig_T3;
  uint16_t dig_P1;
  int16_t dig_P2;
  int16_t dig_P3;
  int16_t dig_P4;
  int16_t dig_P5;
  int16_t dig_P6;
  int16_t dig_P7;
  int16_t dig_P8;
  int16_t dig_P9;
} BMP280_Calib;

static uint16_t read_u16_le(const uint8_t *data)
{
  return (uint16_t)data[0] | ((uint16_t)data[1] << 8);
}

static int16_t read_s16_le(const uint8_t *data)
{
  return (int16_t)read_u16_le(data);
}

static uint8_t sht31_crc8(const uint8_t *data, uint8_t len)
{
  uint8_t crc = 0xFFU;

  for (uint8_t i = 0U; i < len; i++)
  {
    crc ^= data[i];
    for (uint8_t bit = 0U; bit < 8U; bit++)
    {
      if ((crc & 0x80U) != 0U)
      {
        crc = (uint8_t)((crc << 1U) ^ 0x31U);
      }
      else
      {
        crc <<= 1U;
      }
    }
  }

  return crc;
}

static uint16_t bh1750_addr = BH1750_ADDR_LOW;
static uint16_t bmp280_addr = BMP280_ADDR_LOW;
static uint8_t bmp280_ready = 0U;
static BMP280_Calib bmp280_calib;

static uint8_t bh1750_write_cmd(I2C_HandleTypeDef *hi2c, uint16_t addr, uint8_t cmd)
{
  return HAL_I2C_Master_Transmit(hi2c, addr, &cmd, 1U, SENSOR_I2C_TIMEOUT_MS) == HAL_OK;
}

static uint8_t bh1750_start_measurement(I2C_HandleTypeDef *hi2c, uint16_t addr)
{
  if (bh1750_write_cmd(hi2c, addr, BH1750_POWER_ON) == 0U)
  {
    return 0U;
  }

  (void)bh1750_write_cmd(hi2c, addr, BH1750_RESET);

  if (bh1750_write_cmd(hi2c, addr, BH1750_ONE_HIGH_RES_MODE) == 0U)
  {
    return 0U;
  }

  bh1750_addr = addr;
  return 1U;
}

static uint8_t bh1750_try_read_addr(I2C_HandleTypeDef *hi2c, uint16_t addr, uint32_t *lux_x10)
{
  uint8_t raw[2];

  if (bh1750_start_measurement(hi2c, addr) == 0U)
  {
    return 0U;
  }

  HAL_Delay(BH1750_CONVERSION_MS);

  if (HAL_I2C_Master_Receive(hi2c, addr, raw, sizeof(raw), SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return 0U;
  }

  uint16_t value = ((uint16_t)raw[0] << 8) | raw[1];
  *lux_x10 = ((uint32_t)value * 25U) / 3U;
  return 1U;
}

static uint8_t bh1750_read(I2C_HandleTypeDef *hi2c, uint32_t *lux_x10)
{
  if (bh1750_try_read_addr(hi2c, bh1750_addr, lux_x10) != 0U)
  {
    return 1U;
  }

  if ((bh1750_addr != BH1750_ADDR_LOW) && (bh1750_try_read_addr(hi2c, BH1750_ADDR_LOW, lux_x10) != 0U))
  {
    return 1U;
  }

  if ((bh1750_addr != BH1750_ADDR_HIGH) && (bh1750_try_read_addr(hi2c, BH1750_ADDR_HIGH, lux_x10) != 0U))
  {
    return 1U;
  }

  return 0U;
}

static uint8_t sht31_read(I2C_HandleTypeDef *hi2c, int32_t *temp_x100, uint32_t *humi_x100)
{
  uint8_t cmd[2] = { SHT31_CMD_SINGLE_HIGH_MSB, SHT31_CMD_SINGLE_HIGH_LSB };
  uint8_t raw[6];

  if (HAL_I2C_Master_Transmit(hi2c, SHT31_ADDR, cmd, sizeof(cmd), SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return 0U;
  }

  HAL_Delay(15U);

  if (HAL_I2C_Master_Receive(hi2c, SHT31_ADDR, raw, sizeof(raw), SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return 0U;
  }

  if ((sht31_crc8(&raw[0], 2U) != raw[2]) || (sht31_crc8(&raw[3], 2U) != raw[5]))
  {
    return 0U;
  }

  uint16_t temp_raw = ((uint16_t)raw[0] << 8) | raw[1];
  uint16_t humi_raw = ((uint16_t)raw[3] << 8) | raw[4];

  *temp_x100 = -4500 + (int32_t)(((uint32_t)temp_raw * 17500U) / 65535U);
  *humi_x100 = ((uint32_t)humi_raw * 10000U) / 65535U;

  return 1U;
}

static uint8_t bmp280_read_calib(I2C_HandleTypeDef *hi2c)
{
  uint8_t id = 0U;
  uint8_t calib[24];

  if (HAL_I2C_Mem_Read(hi2c, BMP280_ADDR_LOW, BMP280_REG_ID, I2C_MEMADD_SIZE_8BIT, &id, 1U, SENSOR_I2C_TIMEOUT_MS) == HAL_OK)
  {
    bmp280_addr = BMP280_ADDR_LOW;
  }
  else if (HAL_I2C_Mem_Read(hi2c, BMP280_ADDR_HIGH, BMP280_REG_ID, I2C_MEMADD_SIZE_8BIT, &id, 1U, SENSOR_I2C_TIMEOUT_MS) == HAL_OK)
  {
    bmp280_addr = BMP280_ADDR_HIGH;
  }
  else
  {
    return 0U;
  }

  if (id != BMP280_CHIP_ID)
  {
    return 0U;
  }

  if (HAL_I2C_Mem_Read(hi2c, bmp280_addr, BMP280_REG_CALIB, I2C_MEMADD_SIZE_8BIT, calib, sizeof(calib), SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return 0U;
  }

  bmp280_calib.dig_T1 = read_u16_le(&calib[0]);
  bmp280_calib.dig_T2 = read_s16_le(&calib[2]);
  bmp280_calib.dig_T3 = read_s16_le(&calib[4]);
  bmp280_calib.dig_P1 = read_u16_le(&calib[6]);
  bmp280_calib.dig_P2 = read_s16_le(&calib[8]);
  bmp280_calib.dig_P3 = read_s16_le(&calib[10]);
  bmp280_calib.dig_P4 = read_s16_le(&calib[12]);
  bmp280_calib.dig_P5 = read_s16_le(&calib[14]);
  bmp280_calib.dig_P6 = read_s16_le(&calib[16]);
  bmp280_calib.dig_P7 = read_s16_le(&calib[18]);
  bmp280_calib.dig_P8 = read_s16_le(&calib[20]);
  bmp280_calib.dig_P9 = read_s16_le(&calib[22]);

  return 1U;
}

static void bmp280_init(I2C_HandleTypeDef *hi2c)
{
  uint8_t config = 0xA0U;
  uint8_t ctrl_meas = 0x27U;

  bmp280_ready = 0U;

  if (bmp280_read_calib(hi2c) == 0U)
  {
    return;
  }

  if (HAL_I2C_Mem_Write(hi2c, bmp280_addr, BMP280_REG_CONFIG, I2C_MEMADD_SIZE_8BIT, &config, 1U, SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return;
  }

  if (HAL_I2C_Mem_Write(hi2c, bmp280_addr, BMP280_REG_CTRL_MEAS, I2C_MEMADD_SIZE_8BIT, &ctrl_meas, 1U, SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    return;
  }

  bmp280_ready = 1U;
}

static uint8_t bmp280_read(I2C_HandleTypeDef *hi2c, int32_t *temp_x100, uint32_t *press_pa)
{
  uint8_t raw[6];

  if (bmp280_ready == 0U)
  {
    bmp280_init(hi2c);
    if (bmp280_ready == 0U)
    {
      return 0U;
    }
  }

  if (HAL_I2C_Mem_Read(hi2c, bmp280_addr, BMP280_REG_PRESS_MSB, I2C_MEMADD_SIZE_8BIT, raw, sizeof(raw), SENSOR_I2C_TIMEOUT_MS) != HAL_OK)
  {
    bmp280_ready = 0U;
    return 0U;
  }

  int32_t adc_p = ((int32_t)raw[0] << 12) | ((int32_t)raw[1] << 4) | ((int32_t)raw[2] >> 4);
  int32_t adc_t = ((int32_t)raw[3] << 12) | ((int32_t)raw[4] << 4) | ((int32_t)raw[5] >> 4);

  int32_t var1 = ((((adc_t >> 3) - ((int32_t)bmp280_calib.dig_T1 << 1))) * ((int32_t)bmp280_calib.dig_T2)) >> 11;
  int32_t var2 = (((((adc_t >> 4) - ((int32_t)bmp280_calib.dig_T1)) * ((adc_t >> 4) - ((int32_t)bmp280_calib.dig_T1))) >> 12) *
                  ((int32_t)bmp280_calib.dig_T3)) >> 14;
  int32_t t_fine = var1 + var2;
  *temp_x100 = (t_fine * 5 + 128) >> 8;

  int64_t p_var1 = ((int64_t)t_fine) - 128000;
  int64_t p_var2 = p_var1 * p_var1 * (int64_t)bmp280_calib.dig_P6;
  p_var2 = p_var2 + ((p_var1 * (int64_t)bmp280_calib.dig_P5) << 17);
  p_var2 = p_var2 + (((int64_t)bmp280_calib.dig_P4) << 35);
  p_var1 = ((p_var1 * p_var1 * (int64_t)bmp280_calib.dig_P3) >> 8) + ((p_var1 * (int64_t)bmp280_calib.dig_P2) << 12);
  p_var1 = (((((int64_t)1) << 47) + p_var1)) * ((int64_t)bmp280_calib.dig_P1) >> 33;

  if (p_var1 == 0)
  {
    return 0U;
  }

  int64_t pressure = 1048576 - adc_p;
  pressure = (((pressure << 31) - p_var2) * 3125) / p_var1;
  p_var1 = (((int64_t)bmp280_calib.dig_P9) * (pressure >> 13) * (pressure >> 13)) >> 25;
  p_var2 = (((int64_t)bmp280_calib.dig_P8) * pressure) >> 19;
  pressure = ((pressure + p_var1 + p_var2) >> 8) + (((int64_t)bmp280_calib.dig_P7) << 4);

  *press_pa = (uint32_t)(pressure >> 8);
  return 1U;
}

void SensorI2C_Init(I2C_HandleTypeDef *hi2c)
{
  bh1750_addr = BH1750_ADDR_LOW;
  bmp280_addr = BMP280_ADDR_LOW;
  bmp280_ready = 0U;
  memset(&bmp280_calib, 0, sizeof(bmp280_calib));

  bmp280_init(hi2c);
}

void SensorI2C_ReadAll(I2C_HandleTypeDef *hi2c, SensorI2C_Data *data)
{
  memset(data, 0, sizeof(*data));

  data->bh1750_ok = bh1750_read(hi2c, &data->lux_x10);
  data->sht31_ok = sht31_read(hi2c, &data->sht31_temp_x100, &data->sht31_humi_x100);
  data->bmp280_ok = bmp280_read(hi2c, &data->bmp280_temp_x100, &data->bmp280_press_pa);
}
