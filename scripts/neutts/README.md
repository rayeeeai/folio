# Folio private speech bridge

The reader defaults to on-device speech. This optional bridge serves one person through an SSH tunnel. There is no public API endpoint, hosted inference, subscription or automatic model download. The model runs with one inference thread. A Docker Compose project named `folio-neutts` limits the service to one CPU and 768 MiB of memory, with no additional swap allowance. It has no network interface beyond container loopback. The host and other containers still share physical resources.

## 1. Check the existing Linux host first

From a local checkout, review [preflight.sh](preflight.sh) and run this on your computer with your existing SSH destination.

```sh
ssh USER@HOST 'sh -s' < scripts/neutts/preflight.sh
```

The script checks CPU features, available memory, disk space and Docker support without installing anything. The [CPU runtime](https://github.com/neuphonic/neutts) needs AVX2 on x86-64 or Armv8.2 with dot product and half precision on ARM64. Check the **guest** features. The container supplies Python, glibc and FFmpeg. As a conservative starting point, allow at least 1 GiB of available RAM under normal load and at least 2 GiB free for the image, unpacking and model. Check the Docker storage partition too. If the existing engine cannot enforce CPU, memory and swap limits, or other applications have little headroom, keep local playback. No host package changes, proxy changes, firewall changes or Docker restarts are required by this design.

**Cost gate.** Leave this disabled if you cannot rule out incremental charges. Verify actual egress, transfer in both directions, burst CPU credits, storage, snapshots and hard stops with your provider, including other projects on the account. A billing alert alone cannot prevent overages. A 32 kbps MP3 needs about 14.4 MB per playing hour before framing, requests, SSH, canceled work and retransmissions. The service reserves the encoded payload plus 1 KiB per successful clip before writing it. The counter persists across restarts and has no automatic monthly reset. It cannot measure or cap your cloud bill. The default byte limit is **zero** and prevents startup. Leave the service off unless you have a verified allowance. The browser always has local mode.

## 2. Prepare offline resources separately

Only proceed after the checks above. Use private directories **outside** the source checkout. Keep the dedicated key, model and state out of the Pages site, Docker build context, Git and backups shared with other projects.

1. Read the [NeuTTS Mini 1 terms](https://huggingface.co/neuphonic/neutts-mini-1) and personally approve access if you agree. Download the matching `neutts-backbone-q8_0.gguf` and `neutts-decoder-q8_0.gguf` to a private `model` folder. No voice cloning files or Hugging Face keys belong on the server or in Folio.
2. Build the [2.1.0](https://pypi.org/project/neutts/2.1.0/) image on a separate local builder with available capacity. Use `linux/arm64` for an ARM server. Use the matching architecture for the resulting image and a local Docker context. Keep the tarball private.

```sh
docker build --platform linux/amd64 -t folio-neutts:2.1.0 scripts/neutts
docker save folio-neutts:2.1.0 | gzip > "$HOME/folio-neutts-image.tar.gz"
```

3. Use a dedicated non-root account on a Linux host with an existing compatible Docker engine and Compose v2. This example assumes ordinary host UID mapping. If using rootless Docker or remapped users, check mount ownership and socket access before proceeding. Never make the key or socket world-readable. Use a fresh private directory under the SSH account's home. Ensure the Compose project name and image tag are unused by any other workload. Transfer only `compose.yaml`, the private `model` directory and the image archive there through SSH. Do not share an environment file with another service.

## 3. Initialize once on the server

From that private directory, with a normal non-root account, initialize a new key and ledger once. Never reset an existing counter to get around the spending limit.

```sh
umask 077
mkdir -m 700 state && printf '0\n' > state/used
( set -C && openssl rand -hex 32 > key )
docker load -i folio-neutts-image.tar.gz
export FOLIO_UID="$(id -u)" FOLIO_GID="$(id -g)"
docker compose -p folio-neutts config --quiet
```

Review `compose.yaml`. It binds only the private model and key read-only, plus the bridge's own state directory for its ledger and Unix socket. It runs without a public port, telemetry, automatic pulls, model downloads or automatic restarts. Temporary audio encoding uses a small RAM filesystem. No text or audio is stored in the ledger.

Only if billing and resource checks passed, export `FOLIO_LIMIT_BYTES` as an integer cumulative allowance well below the included transfer budget. The following command refuses an unset limit. Check the container is running, that the socket exists and that memory and CPU usage leave space for other projects.

```sh
: "${FOLIO_LIMIT_BYTES:?Leave off until the provider hard cap and included resources are confirmed}"
docker compose -p folio-neutts up -d --pull never --no-build
docker compose -p folio-neutts ps -a
test -S state/speech.sock
docker compose -p folio-neutts stats --no-stream
```

On a two-core host, test one short sentence first. Compare synthesis time to audio duration. If synthesis is consistently slower than playback, switch to the local voice. To shut down just this project, in the same directory with the same UID/GID exports run `docker compose -p folio-neutts down`. Preserve `state/used`. No other project should be stopped or reconfigured.

## 4. Connect a single book

On the computer that runs the browser, use your existing SSH destination and the **absolute** path of the remote socket. The SSH server must already permit stream-local forwarding. Keep this session open only while reading.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18765:/home/USER/folio-neutts/state/speech.sock USER@HOST
```

Open [Folio](https://rayeeeai.github.io/folio/) and a book, then **Reading tools → Voice and speed → NeuTTS Mini 1**. Enter the Folio-only key through the password field, select a Mandarin voice, and connect. Never enter an SSH or Hugging Face credential. Browser local-network permission may be required. If local access is blocked, keep local speech. Press **V** to start or stop. Closing the book discards the connection. Close the SSH tunnel with Ctrl+C when finished.

The authenticated `POST /v1/check` request carries an empty JSON object. `POST /v1/speech` accepts `text`, `language` and `speaker`. Only the configured Pages origin is accepted. The reply is a four-byte big-endian timing length, that many UTF-8 JSON bytes of [start index, end index, start seconds, end seconds] rows, then MP3 audio. Indices count UTF-16 code units in that request. Source positions come from [written-word timings](https://github.com/neuphonic/neutts/blob/main/neutts/neutts_mini.py). The browser maps each clip back to its reading unit. Long passages allow one lookahead within the same unit. Stopping playback cancels browser requests. An already running synthesis can still finish and count against the limit.

## Local checks

Run `python3 -B -m unittest -v` from this folder with Python 3.12 and FFmpeg with libmp3lame on the path. Tests use a silent stand-in for model inference and real MP3 encoding. They require no credentials, model weights or cloud host.
