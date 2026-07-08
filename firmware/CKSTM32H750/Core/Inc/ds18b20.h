/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    ds18b20.h
  * @brief   DS18B20 OneWire temperature reader.
  ******************************************************************************
  */
/* USER CODE END Header */

#ifndef __DS18B20_H__
#define __DS18B20_H__

#ifdef __cplusplus
extern "C" {
#endif

#include "main.h"

void DS18B20_Init(void);
uint8_t DS18B20_ReadTemperature(int32_t *temp_x100);

#ifdef __cplusplus
}
#endif

#endif /* __DS18B20_H__ */
