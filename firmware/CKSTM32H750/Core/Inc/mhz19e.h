/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    mhz19e.h
  * @brief   MH-Z19E NDIR CO2 sensor driver (UART4, 9600bps).
  ******************************************************************************
  */
/* USER CODE END Header */

#ifndef __MHZ19E_H__
#define __MHZ19E_H__

#ifdef __cplusplus
extern "C" {
#endif

#include "main.h"

void MHZ19E_Init(UART_HandleTypeDef *huart);
uint8_t MHZ19E_ReadCO2(UART_HandleTypeDef *huart, uint16_t *co2_ppm);

#ifdef __cplusplus
}
#endif

#endif /* __MHZ19E_H__ */
