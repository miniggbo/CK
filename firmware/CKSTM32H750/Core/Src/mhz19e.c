/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file    mhz19e.c
  * @brief   MH-Z19E NDIR CO2 sensor driver (UART4, 9600bps).
  *
  * Protocol: 9-byte request → 9-byte response
  *   Command 0x86: Read CO2 concentration
  *   Request:  FF 01 86 00 00 00 00 00 checksum
  *   Response: FF 86 high low 00 00 00 00 checksum
  *   CO2 = high * 256 + low  [ppm]
  *
  *   Command 0x79: ABC calibration ON/OFF
  *   Request:  FF 01 79 A0 00 00 00 00 checksum  → OFF
  *            FF 01 79 00 00 00 00 00 checksum  → ON
  *
  * This driver uses polling — it never calls HAL_UART_Receive_IT.
  * IRQ-based UART communication on UART4 is intentionally left disabled
  * so the sensor can be added without touching the existing IRQ chain.
  ******************************************************************************
  */
/* USER CODE END Header */

#include "mhz19e.h"

#include <string.h>

#define MHZ19E_REQUEST_SIZE      9U
#define MHZ19E_RESPONSE_SIZE     9U
#define MHZ19E_RESPONSE_TIMEOUT 200U          /* ms — sensor spec says ≤100ms */
#define MHZ19E_CMD_READ_CO2     0x86U

/* ── checksum ──────────────────────────────────────────────────────────── */

static uint8_t mhz19e_checksum(const uint8_t *packet, uint8_t len)
{
  uint8_t sum = 0U;
  for (uint8_t i = 1U; i < (len - 1U); i++)   /* exclude start byte and checksum field */
  {
    sum += packet[i];
  }
  sum = (uint8_t)(0xFFU - sum + 1U);           /* two's complement */
  return sum;
}

/* ── send ──────────────────────────────────────────────────────────────── */

static uint8_t mhz19e_send(UART_HandleTypeDef *huart, const uint8_t *request, uint8_t len)
{
  if (HAL_UART_Transmit(huart, (uint8_t *)request, (uint16_t)len, MHZ19E_RESPONSE_TIMEOUT) != HAL_OK)
  {
    return 0U;
  }
  return 1U;
}

/* ── receive ───────────────────────────────────────────────────────────── */

static uint8_t mhz19e_receive(UART_HandleTypeDef *huart, uint8_t *response, uint8_t len)
{
  /* 冷启动或应答帧间隔期间不清空缓冲区，避免打断前一条帧尾 */
  uint8_t discard[MHZ19E_RESPONSE_SIZE * 2];
  uint32_t now = HAL_GetTick();
  uint32_t deadline = now + 40U;

  while (HAL_GetTick() < deadline)
  {
    /* block for up to ~40ms to find the leading 0xFF of the response */
    while (__HAL_UART_GET_FLAG(huart, UART_FLAG_RXNE) == RESET)
    {
      if (HAL_GetTick() > deadline)
      {
        goto timeout;
      }
    }

    uint8_t ch;
    HAL_UART_Receive(huart, &ch, 1U, 1U);
    if (ch != 0xFFU)
    {
      continue;                               /* skip non-start bytes */
    }

    /* got start byte — receive remaining 8 bytes within 80ms */
    response[0] = ch;
    if (HAL_UART_Receive(huart, response + 1U, len - 1U, MHZ19E_RESPONSE_TIMEOUT) != HAL_OK)
    {
      return 0U;
    }

    if (response[0] == 0xFFU && response[1] == MHZ19E_CMD_READ_CO2)
    {
      if (mhz19e_checksum(response, len) != response[len - 1U])
      {
        continue;                              /* checksum mismatch, try next frame */
      }
      return 1U;
    }

    /* 它不是我们的帧 — 继续往后扫描 */
  }

timeout:
  return 0U;
}

/* ── public API ────────────────────────────────────────────────────────── */

void MHZ19E_Init(UART_HandleTypeDef *huart)
{
  (void)huart;
}

uint8_t MHZ19E_ReadCO2(UART_HandleTypeDef *huart, uint16_t *co2_ppm)
{
  uint8_t request[MHZ19E_REQUEST_SIZE] = {
    0xFFU, 0x01U, MHZ19E_CMD_READ_CO2,
    0x00U, 0x00U, 0x00U, 0x00U, 0x00U,
    0x00U
  };

  request[MHZ19E_REQUEST_SIZE - 1U] = mhz19e_checksum(request, MHZ19E_REQUEST_SIZE);

  if (mhz19e_send(huart, request, MHZ19E_REQUEST_SIZE) == 0U)
  {
    return 0U;
  }

  uint8_t response[MHZ19E_RESPONSE_SIZE];
  memset(response, 0, sizeof(response));

  if (mhz19e_receive(huart, response, MHZ19E_RESPONSE_SIZE) == 0U)
  {
    return 0U;
  }

  *co2_ppm = ((uint16_t)response[2] << 8) | response[3];
  return 1U;
}
