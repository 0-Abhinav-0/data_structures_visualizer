// Linked next to main.cpp as a separate translation unit, so the user's line
// numbers never move. Makes stdout/stderr unbuffered so `stdout_so_far` is
// exact at every traced step, even when the user calls
// ios::sync_with_stdio(false) (unitbuf is a stream flag and survives that).
#include <cstdio>
#include <iostream>

namespace {
struct TraceLabUnbuffer {
  TraceLabUnbuffer() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::setvbuf(stderr, nullptr, _IONBF, 0);
    std::cout.setf(std::ios::unitbuf);
    std::cerr.setf(std::ios::unitbuf);
  }
};
TraceLabUnbuffer tracelab_unbuffer_instance;
}  // namespace
