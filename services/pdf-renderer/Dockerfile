# Certificate PDF renderer: Gotenberg (LibreOffice) with the college's fonts.
#
# Put every .ttf / .otf the Word templates use in ./fonts before building.
# LibreOffice silently swaps in another font when one is missing, so the
# build fails if ./fonts has no font files.
FROM gotenberg/gotenberg:8

USER root
COPY fonts/ /usr/local/share/fonts/certificates/
RUN set -eux; \
    count=$(find /usr/local/share/fonts/certificates -type f \( -iname '*.ttf' -o -iname '*.otf' -o -iname '*.ttc' \) | wc -l); \
    if [ "$count" -eq 0 ]; then echo "No font files in services/pdf-renderer/fonts" >&2; exit 1; fi; \
    chmod -R a+r /usr/local/share/fonts/certificates; \
    fc-cache -f; \
    echo "Installed certificate fonts:"; \
    fc-list : family | sort -u
USER gotenberg

# Cloud Run passes the port in $PORT. Basic auth credentials come from
# GOTENBERG_API_BASIC_AUTH_USERNAME / GOTENBERG_API_BASIC_AUTH_PASSWORD.
CMD ["gotenberg", \
     "--api-port-from-env=PORT", \
     "--api-enable-basic-auth", \
     "--api-timeout=120s", \
     "--chromium-auto-start=false", \
     "--libreoffice-auto-start=true", \
     "--log-level=info"]
