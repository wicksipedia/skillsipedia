#!/usr/bin/env bash
exec bun "$(dirname "$0")/scripts/install.ts" "$@"
