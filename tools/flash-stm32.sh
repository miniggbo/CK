#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STM32_DIR="$ROOT_DIR/firmware/CKSTM32H750"
ELF_FILE="${1:-$STM32_DIR/build/Debug/CK.elf}"

if ! command -v openocd >/dev/null 2>&1; then
  echo "openocd not found. Run: ./tools/setup-stm32-dev-env.sh" >&2
  exit 1
fi

if [ ! -f "$ELF_FILE" ]; then
  echo "ELF not found: $ELF_FILE" >&2
  echo "Build first: cd firmware/CKSTM32H750 && cmake --preset Debug && cmake --build --preset Debug" >&2
  exit 1
fi

openocd \
  -f interface/stlink.cfg \
  -f target/stm32h7x.cfg \
  -c "program $ELF_FILE verify reset exit"
