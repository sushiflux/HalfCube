// halfcube-render: calculates photorealistic pictures with Cycles for the desktop program. Messages on standard input and output, no
// arguments, no files, no window; see protocol/render-protocol.json.
#include "cycles_renderer.h"

#include "render/shell.hpp"

#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <new>

#include <windows.h>

namespace {

// An exception nobody catches on a thread of Cycles ends the program through abort(). The handler of the shell for such an end counts only
// for the shell's own threads, this one for all: when it was the memory, the exit code says so.
void on_abort(int)
{
  if (const std::exception_ptr error = std::current_exception()) {
    try {
      std::rethrow_exception(error);
    }
    catch (const std::bad_alloc &) {
      std::fprintf(stderr, "halfcube-render: exits with code %d: there was not enough memory\n", hc::render::kExitOutOfMemory);
      std::fflush(stderr);
      std::_Exit(hc::render::kExitOutOfMemory);
    }
    catch (...) {
    }
  }
}

}  // namespace

int main(int argc, char **)
{
  // A picture takes every processor for minutes: whatever else runs goes first.
  SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
  std::signal(SIGABRT, on_abort);
  halfcube::render::CyclesRenderer renderer;
  return hc::render::runProgram(argc, renderer);
}
