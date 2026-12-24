#!/bin/bash
# Builds Ritvo's own MobileVLCKit (iPhone, iPad) and TVVLCKit (Apple TV) from
# VideoLAN's source: the same VLCKit 3.7.5 and libVLC revision as the official
# kits, without the source files under the GPL and with a fix for a crash
# with DTS channels (Scripts/vlckit/*.patch; why, in
# docs/REPRODUCTOR_LICENCIAS.md). Anyone can repeat it with this
# script: it is also the recipe the LGPL asks us to publish.
#
# Everything is downloaded from VideoLAN and checked against the SHA-512 that
# VLC pins; if a package is not there, the build stops instead of looking
# elsewhere. Needs Xcode, about 12 GB free and an hour or two per system.
# Usage: Scripts/build_vlckit.sh ios|tv [fetch|package]
#   fetch: only prepare the source; package: only the framework, libVLC already built
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="$PWD"
WORK="${RITVO_VLCKIT_WORK:-$HOME/Library/Caches/RitvoVLCKit}"
VLCKIT_TAG=3.7.5
VLCKIT_HASH=a213fd1
LIBVLC_HASH=6de05adc
KIT="$WORK/vlckit-$VLCKIT_TAG"
VLC="$KIT/libvlc/vlc"
system="${1:?ios or tv}"

mkdir -p "$WORK"
[ -d "$KIT" ] || git clone -q --depth 1 --branch "$VLCKIT_TAG" https://code.videolan.org/videolan/VLCKit.git "$KIT"
git -C "$KIT" rev-parse HEAD | grep -q "^$VLCKIT_HASH" || { echo "build_vlckit: VLCKit is not at $VLCKIT_HASH" >&2; exit 1; }
if [ ! -d "$VLC" ]; then
  rm -rf "$VLC.partial"
  git clone -q --branch 3.0.x --single-branch --shallow-since=2026-06-01 https://code.videolan.org/videolan/vlc.git "$VLC.partial"
  git -C "$VLC.partial" checkout -q -B ritvo "$LIBVLC_HASH"
  git -C "$VLC.partial" -c user.name=Ritvo -c user.email=ritvo@localhost am -q --whitespace=nowarn \
    "$KIT"/libvlc/patches/*.patch "$REPO"/Scripts/vlckit/*.patch
  # VideoLAN's mirror or nothing: no second source for a package.
  python3 -I - "$VLC.partial/contrib/src/main.mak" "$VLC.partial/extras/tools/tools.mak" <<'P'
import re, sys
for path in sys.argv[1:]:
    text = open(path).read()
    # A package missing from the mirror only falls back to VideoLAN itself;
    # the checksum that follows in tools.mak stays.
    new, n = re.subn(r'\( \$\(call download,\$\(1\)\) && echo "[^"\n]*" \)',
                     lambda m: '$(if $(findstring videolan.org/,$(1)),$(call download,$(1)),false)', text)
    assert n == 1, path
    new = new.replace('http://downloads.videolan.org', 'https://downloads.videolan.org').replace('http://download.videolan.org', 'https://download.videolan.org')
    open(path, 'w').write(new)
P
  # VideoLAN's mirror lacks the ninja this revision asks for: the one VLC
  # pinned before it, with the checksum of that commit. Only a build tool.
  tools="$VLC.partial/extras/tools"
  sed -i '' -e 's/^NINJA_VERSION=.*/NINJA_VERSION=1.11.1/' -e 's/^NINJA_BUILD_NAME=.*/NINJA_BUILD_NAME=$(NINJA_VERSION)/' "$tools/packages.mak"
  sed -i '' -e 's/^ninja: UNPACK_DIR=.*/ninja: UNPACK_DIR=ninja-1.11.1.g95dee.kitware.jobserver-1/' "$tools/tools.mak"
  sed -i '' -e '/ ninja-/d' "$tools/SHA512SUMS"
  echo "37b3a421419b16930e53181c431fe3b4afd55ac54733a5df08376641fd2fb88eeb73ee7abe3788f3e491e7c1b215c7f35aefa66f44b09008ad22b76ab2998830  ninja-1.11.1.tar.gz" >> "$tools/SHA512SUMS"
  mv "$VLC.partial" "$VLC"
fi
[ "${2:-}" = fetch ] && exit 0

# Five libraries stay out. zvbi has two files under the GPL v2: VLC's own
# reader (telx, LGPL) shows the teletext subtitles instead. Ritvo plays none
# of what the other four bring, and VideoLAN does not mirror them (AV1
# decodes with dav1d; UPnP, RIST, archives).
python3 -I - "$KIT/buildMobileVLCKit.sh" <<'P'
import sys
path = sys.argv[1]
text = open(path).read()
if '--disable-aom' not in text:
    assert text.count('        --enable-upnp \\\n') == 1
    text = text.replace('        --enable-upnp \\\n', '        --disable-aom --disable-upnp --disable-librist --disable-libarchive \\\n')
    # This Xcode no longer packages for iOS 9, and Ritvo needs 26 anyway.
    target = '               IPHONEOS_DEPLOYMENT_TARGET=${SDK_MIN} \\\n'
    assert text.count(target) == 1
    text = text.replace(target, '               IPHONEOS_DEPLOYMENT_TARGET=26.0 TVOS_DEPLOYMENT_TARGET=26.0 \\\n')
    # With one architecture the script forgets the arm64 simulator.
    simulator = '[ "$FARCH" = "all" ] || (is_simulator_arch $arch);then'
    assert text.count(simulator) == 2
    text = text.replace(simulator, '[ "$BUILD_SIMULATOR" = "yes" ];then')
    text = text.replace('        --enable-zvbi \\\n', '        --disable-zvbi \\\n')
    scary = 'SCARYFLAG="--enable-dvbpsi --enable-avcodec"'
    assert text.count(scary) == 1
    text = text.replace(scary, 'SCARYFLAG="--enable-dvbpsi --enable-avcodec --disable-zvbi --enable-telx"')
    open(path, 'w').write(text)
P

# arm64 only: every device Ritvo runs on and the simulators of an Apple silicon Mac.
flags=(-v -n -a aarch64)
[ "$system" = tv ] && flags+=(-t)
[ "${2:-}" = package ] && flags+=(-l)
cd "$KIT"
MAKE_JOBS="${MAKE_JOBS:-5}" nice -n 10 ./buildMobileVLCKit.sh "${flags[@]}"

# Into the cache that fetch_vlckit.sh links, under this recipe's name.
name=MobileVLCKit; [ "$system" = tv ] && name=TVVLCKit
recipe=$(cd "$REPO" && cat Scripts/build_vlckit.sh Scripts/vlckit/*.patch | shasum -a 256 | cut -c1-12)
kit="${RITVO_VLCKIT_CACHE:-$HOME/Library/Caches/RitvoVendor/vlckit-ritvo}/$recipe/$name"
rm -rf "$kit" && mkdir -p "$kit"
ditto "build/$name.xcframework" "$kit/$name.xcframework"
cp "$VLC/COPYING.LIB" "$kit/COPYING.txt"
(cd "$kit" && find "$name.xcframework" COPYING.txt -type f ! -path '*/dSYMs/*' -print0 | sort -z | xargs -0 shasum -a 256 > sha256)
echo "build_vlckit: $name ready in $kit"

# The website publishes this recipe (web/vlc.html).
mkdir -p "$REPO/web/vlc" && cp "$REPO/Scripts/build_vlckit.sh" "$REPO"/Scripts/vlckit/*.patch "$REPO/web/vlc/"
