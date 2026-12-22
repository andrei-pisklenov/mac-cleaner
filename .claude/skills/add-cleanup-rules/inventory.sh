#!/bin/zsh
# Read-only inventory for the add-cleanup-rules skill. It only lists and measures with
# plutil, mdls and du: it never opens, changes, moves or deletes anything.
#
#   inventory.sh apps      one line per installed app: name, bundle ID, last use, data size, folders
#   inventory.sh folders   every top-level folder in ~/Library/{Caches,Application Support,
#                          Containers,Group Containers} and every dot-folder in the home folder
#                          (coverage.mjs sorts them by size)
#
# Output is tab-separated, sizes in KiB, paths with ~. It describes this Mac only: it belongs in
# the report to the user, never in the repository.
emulate -L zsh
setopt null_glob
L=$HOME/Library
DATA_DIRS=(Caches "Application Support" Containers Logs HTTPStorages WebKit)

# Prints "<KiB>\t<partial>" for the given folders; partial is "yes" when du could not read
# everything (usually Full Disk Access is missing for Containers).
measure() {
  (( $# )) || { print -r -- $'0\tno'; return; }
  # du prints sizes as "<KiB>\t<path>" and problems as "du: ...": tell them apart by the prefix.
  du -sk "$@" 2>&1 | awk '/^[0-9]/ {s+=$1; next} {p="yes"} END {printf "%d\t%s\n", s, (p ? p : "no")}'
}

apps() {
  print -r -- $'app\tbundle_id\tlast_used\tdata_kib\tpartial\tfolders'
  local app plist id name used cand base g
  local -a folders
  for app in /Applications/*.app /Applications/*/*.app $HOME/Applications/*.app $HOME/Applications/*/*.app; do
    plist="$app/Contents/Info.plist"
    [[ -f $plist ]] || continue
    id=$(plutil -extract CFBundleIdentifier raw -o - "$plist" 2>/dev/null) || continue
    name=${${app:t}%.app}
    used=$(mdls -raw -name kMDItemLastUsedDate "$app" 2>/dev/null)
    # No Spotlight date means "last use unknown", never "unused".
    [[ -z $used || $used == "(null)" ]] && used=unknown
    folders=()
    for base in $DATA_DIRS; do
      for cand in "$L/$base/$id" "$L/$base/$name"; do
        [[ -d $cand && ! -L $cand ]] && folders+=("$cand")
      done
    done
    for cand in "$L/Saved Application State/$id.savedState" "$L/Caches/$id.ShipIt"; do
      [[ -d $cand && ! -L $cand ]] && folders+=("$cand")
    done
    # Group containers are named "<team ID>.<id>" or "group.<id>".
    for g in "$L/Group Containers/"*"$id"*(/N); do folders+=("$g"); done
    folders=(${(u)folders})
    print -r -- "$name	$id	$used	$(measure "${folders[@]}")	${(j:|:)${folders[@]/#$HOME/~}}"
  done
}

folders() {
  print -r -- $'folder\tkib\tpartial'
  local f
  for f in "$L/Caches/"*(/N) "$L/Application Support/"*(/N) "$L/Containers/"*(/N) \
           "$L/Group Containers/"*(/N) $HOME/.*(/N); do
    [[ -L $f ]] && continue
    print -r -- "${f/#$HOME/~}	$(measure "$f")"
  done
}

case ${1:-apps} in
  apps) apps ;;
  folders) folders ;;
  *) print -u2 "usage: inventory.sh [apps|folders]"; exit 2 ;;
esac
