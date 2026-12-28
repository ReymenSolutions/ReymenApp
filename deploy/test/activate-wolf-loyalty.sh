#!/usr/bin/env bash
# Activa únicamente los programas de lealtad aprobados para Taller Wolf en TEST.
source "$(dirname "$0")/common.sh"
need_env
build_tools
tools reymen-test-tools npx tsx scripts/activate-wolf-loyalty-test.ts
