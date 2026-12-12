# TraceLab execution sandbox: g++ + gdb (+ python3 for the driver).
# Build:  docker build -t tracelab-sandbox:latest sandbox/
#
# The backend starts one container per request with (see backend/app/executor.py):
#   --network none --read-only --tmpfs /tmp:rw,exec,size=64m
#   --memory 256m --memory-swap 256m --pids-limit 64 --cpus 1
#   --cap-drop ALL --security-opt no-new-privileges
#   --security-opt seccomp=<Docker default profile>   (see sandbox/README.md)
#   --user 10001:10001   -v <job>:/job:ro
FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends g++ gdb python3 util-linux libc6-dbg \
 && rm -rf /var/lib/apt/lists/*

# Unprivileged user; nothing in the image is writable by it.
RUN groupadd -g 10001 runner && useradd -u 10001 -g 10001 -M -s /usr/sbin/nologin runner

COPY tracer/ /sandbox/
RUN chmod -R a-w /sandbox

USER 10001:10001
WORKDIR /tmp
ENV HOME=/tmp
ENTRYPOINT ["python3", "/sandbox/driver.py"]
