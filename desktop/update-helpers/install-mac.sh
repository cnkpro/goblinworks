# The current process and its windows must finish writing before the swap.
stage=$GOBLIN_UPDATE_STAGE
target=$GOBLIN_UPDATE_TARGET
printf '%s' "$$" > "$stage/helper-pid"
remaining=180
while kill -0 "$GOBLIN_UPDATE_PARENT" 2>/dev/null; do
    if [ "$remaining" -le 0 ]; then
        printf '%s\n' 'Goblinworks was still open. Check for updates again.' > "$GOBLIN_UPDATE_ERROR"
        /bin/rm -f "$stage/handed-off"
        exit 1
    fi
    remaining=$((remaining - 1))
    /bin/sleep 1
done

incoming="$stage/package/Goblinworks.app"
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$target/Contents/Info.plist" 2>/dev/null)
if [ "$id" != 'com.cnkpro.goblinworks' ] || [ -L "$target" ] ||
   ! "$target/Contents/Helpers/GoblinworksSwap" "$target" "$incoming"; then
    printf '%s\n' 'Could not exchange app bundles. Check write access and try again.' > "$GOBLIN_UPDATE_ERROR"
    /bin/rm -f "$stage/handed-off"
    exit 1
fi
printf 1 > "$stage/completed"
[ -e "$stage/reopen" ] && GOBLIN_UPDATE_RELAUNCH=1
/bin/rm -rf "$stage"
if [ "$GOBLIN_UPDATE_RELAUNCH" = 1 ]; then
    /usr/bin/open "$target" || printf '%s\n' 'Update installed. Open Goblinworks to continue.' > "$GOBLIN_UPDATE_ERROR"
fi
