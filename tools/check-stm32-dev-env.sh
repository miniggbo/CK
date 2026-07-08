#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STM32_DIR="$ROOT_DIR/firmware/CKSTM32H750"

missing=0

check_cmd() {
  local cmd="$1"
  local hint="$2"
  if command -v "$cmd" >/dev/null 2>&1; then
    printf "OK   %-24s %s\n" "$cmd" "$(command -v "$cmd")"
  else
    printf "MISS %-24s %s\n" "$cmd" "$hint"
    missing=1
  fi
}

echo "Checking STM32 development environment..."
check_cmd arm-none-eabi-gcc "install gcc-arm-none-eabi"
check_cmd arm-none-eabi-objcopy "install binutils-arm-none-eabi"
check_cmd cmake "install cmake"
check_cmd ninja "install ninja-build"
check_cmd openocd "install openocd"
check_cmd st-flash "install stlink-tools"
check_cmd gdb-multiarch "install gdb-multiarch"
check_cmd java "install openjdk-17-jre for STM32CubeMX"

echo
echo "Version summary:"
command -v arm-none-eabi-gcc >/dev/null 2>&1 && arm-none-eabi-gcc --version | head -1 || true
command -v cmake >/dev/null 2>&1 && cmake --version | head -1 || true
command -v ninja >/dev/null 2>&1 && ninja --version || true
command -v openocd >/dev/null 2>&1 && openocd --version 2>&1 | head -1 || true
command -v java >/dev/null 2>&1 && java -version 2>&1 | head -1 || true

if [ "$missing" -ne 0 ]; then
  echo
  echo "Some tools are missing. Run:"
  echo "  ./tools/setup-stm32-dev-env.sh"
  exit 1
fi

echo
echo "Configuring STM32 project..."
(cd "$STM32_DIR" && cmake --preset Debug)

echo
echo "Building STM32 project..."
(cd "$STM32_DIR" && cmake --build --preset Debug)

echo
echo "Build output:"
find "$STM32_DIR/build/Debug" -maxdepth 2 -type f \( -name '*.elf' -o -name '*.hex' -o -name '*.bin' \) -print

echo
echo "USB devices matching STMicroelectronics:"
lsusb | grep -i 'STMicroelectronics\|0483' || true

echo
echo "Environment check finished."
