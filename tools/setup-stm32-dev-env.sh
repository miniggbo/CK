#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

echo "Installing STM32 command-line development environment..."

$SUDO apt-get update
$SUDO apt-get install -y \
  build-essential \
  git \
  curl \
  wget \
  unzip \
  cmake \
  ninja-build \
  gcc-arm-none-eabi \
  binutils-arm-none-eabi \
  gdb-multiarch \
  openocd \
  stlink-tools \
  dfu-util \
  libusb-1.0-0 \
  libusb-1.0-0-dev \
  openjdk-17-jre \
  python3 \
  python3-pip \
  python3-venv

echo "Installing PlatformIO udev rules..."
tmp_rules_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_rules_dir"' EXIT
curl -fsSL https://raw.githubusercontent.com/platformio/platformio-core/develop/platformio/assets/system/99-platformio-udev.rules \
  -o "$tmp_rules_dir/99-platformio-udev.rules"
$SUDO install -m 0644 "$tmp_rules_dir/99-platformio-udev.rules" /etc/udev/rules.d/99-platformio-udev.rules

echo "Installing ST-Link udev rules..."
$SUDO tee /etc/udev/rules.d/49-stlinkv2.rules >/dev/null <<'RULES'
# ST-Link/V2, ST-Link/V2-1, ST-Link/V3
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="3748", MODE="0666", GROUP="plugdev", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="374b", MODE="0666", GROUP="plugdev", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="374d", MODE="0666", GROUP="plugdev", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="374e", MODE="0666", GROUP="plugdev", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="374f", MODE="0666", GROUP="plugdev", TAG+="uaccess"
RULES

$SUDO usermod -aG dialout,plugdev "$USER" || true
$SUDO udevadm control --reload-rules
$SUDO udevadm trigger

echo
echo "Installed versions:"
arm-none-eabi-gcc --version | head -1
cmake --version | head -1
ninja --version
openocd --version 2>&1 | head -1
java -version 2>&1 | head -1

echo
echo "Done. Reboot or log out/in once so dialout/plugdev group changes take effect."
echo "Then run: ./tools/check-stm32-dev-env.sh"
