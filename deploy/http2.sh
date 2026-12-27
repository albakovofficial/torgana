#!/usr/bin/env bash
# Включает HTTP/2 в nginx. Один раз, на сервере, от root:
#   bash /var/www/torgana/deploy/http2.sh          — включить
#   bash /var/www/torgana/deploy/http2.sh off      — вернуть как было
#   bash /var/www/torgana/deploy/http2.sh tls12    — запасной шаг: только TLS 1.2 (tls13 — вернуть)
# Зачем: по HTTP/1.1 браузер и приложение открывают сразу много соединений (на главной было 19). Фильтры провайдеров
# (ТСПУ) принимают такой залп за VPN и замораживают связь — без VPN Торгана не открывалась (27.12). По HTTP/2 все
# запросы идут по одному соединению. Ошибка в настройках — прежний файл возвращается, сайт работает как работал.
set -euo pipefail
SITE="${NGINX_SITE:-/etc/nginx/sites-available/torgana}"
TLS="${NGINX_TLS:-/etc/letsencrypt/options-ssl-nginx.conf}"
case "${1:-on}" in
  on)    FILE="$SITE"; EDIT='/listen .*443 ssl/{/ http2/!s/443 ssl/443 ssl http2/}'; DONE="HTTP/2 включён" ;;
  off)   FILE="$SITE"; EDIT='/listen .*443 ssl/s/ http2//g'; DONE="HTTP/2 выключен" ;;
  tls12) FILE="$TLS"; EDIT='s/^( *ssl_protocols) .*;/\1 TLSv1.2;/'; DONE="Только TLS 1.2" ;;
  tls13) FILE="$TLS"; EDIT='s/^( *ssl_protocols) .*;/\1 TLSv1.2 TLSv1.3;/'; DONE="TLS 1.2 и 1.3" ;;
  *) echo "Не знаю «$1»: on, off, tls12 или tls13"; exit 1 ;;
esac
COPY="$(mktemp)"; cp "$FILE" "$COPY"
sed -i -E "$EDIT" "$FILE"
if ${NGINX:-nginx} -t; then
  ${NGINX:-nginx} -s reload; rm -f "$COPY"; echo "Готово. $DONE."
else
  cat "$COPY" > "$FILE"; rm -f "$COPY"; echo "Не получилось: настройки прежние, сайт работает."; exit 1
fi
