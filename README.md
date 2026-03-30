# wacom-ddc-ui

Web UI to control Wacom Cintiq display settings via DDC/CI on Apple Silicon Macs.

## Why

Wacom Display Settings reports **"no compatible device"** on M3+ Apple Silicon Macs. The app uses DDC/CI to communicate with the Cintiq's on-screen display controller, but Apple changed how DDC/CI works over USB-C/DisplayPort on newer chips. The display and pen work fine — only the settings panel is broken.

This tool bypasses Wacom's app entirely:
- **Brightness, contrast, volume** — sent directly via [m1ddc](https://github.com/waydabber/m1ddc) (DDC/CI)
- **RGB color gain, gamma** — applied via CoreGraphics gamma tables (a compiled Swift helper keeps the gamma state alive across display sleep/wake)

## Controls

- Brightness (DDC/CI)
- Contrast (DDC/CI)
- Red / Green / Blue color gain (CoreGraphics)
- Gamma with presets: 1.0, 1.8, 2.0, 2.2, 2.6 (CoreGraphics)
- Volume (DDC/CI)

## Setup

```bash
brew install m1ddc
swiftc -O -o display-ctl display-ctl.swift
```

## Usage

Double-click `start.command` in Finder, or:

```bash
node server.js
# open http://localhost:3333
```

## Tested with

- MacBook Pro M5
- Wacom Cintiq Pro 16 (DTH-1620) over USB-C
- macOS Tahoe

## Requirements

- Apple Silicon Mac (M1+)
- Node.js
- Xcode Command Line Tools (for compiling the Swift helper)
- m1ddc (`brew install m1ddc`)
- Cintiq connected via USB-C (DisplayPort Alt Mode)
