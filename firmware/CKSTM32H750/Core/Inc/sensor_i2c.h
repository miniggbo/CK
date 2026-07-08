/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    sensor_i2c.h
  * @brief   I2C sensor acquisition for BH1750, SHT31 and BMP280.
  ******************************************************************************
  */
/* USER CODE END Header */

#ifndef __SENSOR_I2C_H__
#define __SENSOR_I2C_H__

#ifdef __cplusplus
extern "C" {
#endif

#include "main.h"

typedef struct
{
  uint8_t bh1750_ok;
  uint32_t lux_x10;

  uint8_t sht31_ok;
  int32_t sht31_temp_x100;
  uint32_t sht31_humi_x100;

  uint8_t bmp280_ok;
  int32_t bmp280_temp_x100;
  uint32_t bmp280_press_pa;
} SensorI2C_Data;

void SensorI2C_Init(I2C_HandleTypeDef *hi2c);
void SensorI2C_ReadAll(I2C_HandleTypeDef *hi2c, SensorI2C_Data *data);

#ifdef __cplusplus
}
#endif

#endif /* __SENSOR_I2C_H__ */
