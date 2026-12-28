# shellcheck shell=bash
# For the other scripts, which read it with "source". It runs nothing by itself.

# Runs a command that asks GitHub, and prints its answer. GitHub sometimes gives an empty or a
# broken answer, which says nothing about what was asked, so the command is run up to 5 times.
# Only for a command that may run twice. An answer that says "not found" is an answer: it is not
# asked again, and the function returns 44.
ask() {
  local tries answer errors
  errors="$(mktemp)"
  for tries in 1 2 3 4 5; do
    if answer="$("$@" 2> "$errors")"; then
      rm -f "$errors"
      if [ -n "$answer" ]; then printf '%s\n' "$answer"; fi
      return 0
    fi
    if grep -q 'HTTP 404' "$errors"; then
      rm -f "$errors"
      return 44
    fi
    echo "No answer from GitHub on try $tries of 5: $(head -c 300 "$errors")" >&2
    if [ "$tries" -lt 5 ]; then sleep "${WAIT:-10}"; fi
  done
  rm -f "$errors"
  return 1
}
