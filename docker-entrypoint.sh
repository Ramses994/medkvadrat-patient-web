#!/bin/sh
# Writes clinic phone and seasonal flag for the SPA without inline scripts (CSP stays strict).
set -eu
phone=${CLINIC_PHONE:-}
# Escape for JSON string.
escaped=$(printf '%s' "$phone" | sed 's/\\/\\\\/g; s/"/\\"/g')
seasonal=true
case "${SEASONAL_NY:-true}" in
  0|false|FALSE|no|NO|off|OFF) seasonal=false ;;
esac
printf '{"clinic_phone":"%s","seasonal_ny":%s}\n' "$escaped" "$seasonal" > /usr/share/nginx/html/runtime-config.json
