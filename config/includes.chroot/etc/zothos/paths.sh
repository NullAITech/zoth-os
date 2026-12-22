# Portable ZothOS roots. POSIX sh.
# Source this from shell tools. Overrides: the environment, then /etc/zothos/paths.conf.
# ZOTH_HOME is the OS account home (directory of $ZOTH_USER).
# ZOTH_ACTIVE_HOME is the caller home when HOME is set.
# ZOTH_SRC_ROOT is the product source root. A personal home checkout is never the default.

if [ -f /etc/zothos/paths.conf ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/zothos/paths.conf
  set +a
fi

: "${ZOTH_USER:=zoth}"
: "${AZOTH_USER:=azoth}"
: "${ZOTH_HOME:=/home/${ZOTH_USER}}"
: "${AZOTH_HOME:=/home/${AZOTH_USER}}"
if [ -n "${HOME:-}" ]; then
  : "${ZOTH_ACTIVE_HOME:=${HOME}}"
else
  : "${ZOTH_ACTIVE_HOME:=${ZOTH_HOME}}"
fi
if [ -z "${ZOTH_SRC_ROOT:-}" ]; then
  if [ -d "${ZOTH_DEV_ROOT:-/mnt/zoth-dev}/zoth-os" ]; then
    ZOTH_SRC_ROOT="${ZOTH_DEV_ROOT:-/mnt/zoth-dev}"
  elif [ -d /opt/zoth-os ]; then
    ZOTH_SRC_ROOT=/opt
  else
    ZOTH_SRC_ROOT=/opt/zoth
  fi
fi

export ZOTH_USER AZOTH_USER ZOTH_HOME AZOTH_HOME ZOTH_ACTIVE_HOME ZOTH_SRC_ROOT
