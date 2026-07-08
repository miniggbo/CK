/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file           : main.h
  * @brief          : Header for main.c file.
  *                   This file contains the common defines of the application.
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

/* Define to prevent recursive inclusion -------------------------------------*/
#ifndef __MAIN_H
#define __MAIN_H

#ifdef __cplusplus
extern "C" {
#endif

/* Includes ------------------------------------------------------------------*/
#include "stm32h7xx_hal.h"

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */

/* USER CODE END Includes */

/* Exported types ------------------------------------------------------------*/
/* USER CODE BEGIN ET */

/* USER CODE END ET */

/* Exported constants --------------------------------------------------------*/
/* USER CODE BEGIN EC */

/* USER CODE END EC */

/* Exported macro ------------------------------------------------------------*/
/* USER CODE BEGIN EM */

/* USER CODE END EM */

/* Exported functions prototypes ---------------------------------------------*/
void Error_Handler(void);

/* USER CODE BEGIN EFP */

/* USER CODE END EFP */

/* Private defines -----------------------------------------------------------*/
#define FLASH_QSPI_IO2_Pin GPIO_PIN_2
#define FLASH_QSPI_IO2_GPIO_Port GPIOE
#define HMI_UART_TX_Pin GPIO_PIN_2
#define HMI_UART_TX_GPIO_Port GPIOA
#define HMI_UART_RX_Pin GPIO_PIN_3
#define HMI_UART_RX_GPIO_Port GPIOA
#define LED_USER1_Pin GPIO_PIN_5
#define LED_USER1_GPIO_Port GPIOA
#define LED_USER2_Pin GPIO_PIN_6
#define LED_USER2_GPIO_Port GPIOA
#define LED_USER3_Pin GPIO_PIN_7
#define LED_USER3_GPIO_Port GPIOA
#define KEY2_Pin GPIO_PIN_0
#define KEY2_GPIO_Port GPIOB
#define KEY1_Pin GPIO_PIN_1
#define KEY1_GPIO_Port GPIOB
#define FLASH_QSPI_CLK_Pin GPIO_PIN_2
#define FLASH_QSPI_CLK_GPIO_Port GPIOB
#define RELAY1_CTRL_Pin GPIO_PIN_7
#define RELAY1_CTRL_GPIO_Port GPIOE
#define RELAY2_CTRL_Pin GPIO_PIN_8
#define RELAY2_CTRL_GPIO_Port GPIOE
#define RELAY3_CTRL_Pin GPIO_PIN_9
#define RELAY3_CTRL_GPIO_Port GPIOE
#define FLASH_QSPI_NCS_Pin GPIO_PIN_10
#define FLASH_QSPI_NCS_GPIO_Port GPIOB
#define TF_SDMMC2_D0_Pin GPIO_PIN_14
#define TF_SDMMC2_D0_GPIO_Port GPIOB
#define TF_SDMMC2_D1_Pin GPIO_PIN_15
#define TF_SDMMC2_D1_GPIO_Port GPIOB
#define FLASH_QSPI_IO0_Pin GPIO_PIN_11
#define FLASH_QSPI_IO0_GPIO_Port GPIOD
#define FLASH_QSPI_IO1_Pin GPIO_PIN_12
#define FLASH_QSPI_IO1_GPIO_Port GPIOD
#define FLASH_QSPI_IO3_Pin GPIO_PIN_13
#define FLASH_QSPI_IO3_GPIO_Port GPIOD
#define LED_PWM1_Pin GPIO_PIN_6
#define LED_PWM1_GPIO_Port GPIOC
#define LED_PWM2_Pin GPIO_PIN_7
#define LED_PWM2_GPIO_Port GPIOC
#define LED_PWM3_Pin GPIO_PIN_8
#define LED_PWM3_GPIO_Port GPIOC
#define FAN_PWM_Pin GPIO_PIN_9
#define FAN_PWM_GPIO_Port GPIOC
#define BUZZER_PWM_Pin GPIO_PIN_8
#define BUZZER_PWM_GPIO_Port GPIOA
#define STM32_BOOT_TX_Pin GPIO_PIN_9
#define STM32_BOOT_TX_GPIO_Port GPIOA
#define STM32_BOOT_RX_Pin GPIO_PIN_10
#define STM32_BOOT_RX_GPIO_Port GPIOA
#define S3_UART_TX_Pin GPIO_PIN_10
#define S3_UART_TX_GPIO_Port GPIOC
#define S3_UART_RX_Pin GPIO_PIN_11
#define S3_UART_RX_GPIO_Port GPIOC
#define UART4_EXT_RX_Pin GPIO_PIN_0
#define UART4_EXT_RX_GPIO_Port GPIOD
#define UART4_EXT_TX_Pin GPIO_PIN_1
#define UART4_EXT_TX_GPIO_Port GPIOD
#define TF_SDMMC2_CLK_Pin GPIO_PIN_6
#define TF_SDMMC2_CLK_GPIO_Port GPIOD
#define TF_SDMMC2_CMD_Pin GPIO_PIN_7
#define TF_SDMMC2_CMD_GPIO_Port GPIOD
#define TF_SDMMC2_D2_Pin GPIO_PIN_3
#define TF_SDMMC2_D2_GPIO_Port GPIOB
#define TF_SDMMC2_D3_Pin GPIO_PIN_4
#define TF_SDMMC2_D3_GPIO_Port GPIOB
#define DS18B20_DQ_Pin GPIO_PIN_5
#define DS18B20_DQ_GPIO_Port GPIOB
#define SENSOR_I2C_SDA_Pin GPIO_PIN_6
#define SENSOR_I2C_SDA_GPIO_Port GPIOB
#define SENSOR_I2C_SCL_Pin GPIO_PIN_7
#define SENSOR_I2C_SCL_GPIO_Port GPIOB

/* USER CODE BEGIN Private defines */

/* USER CODE END Private defines */

#ifdef __cplusplus
}
#endif

#endif /* __MAIN_H */
