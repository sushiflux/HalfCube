// The kernel (OCCT) looks for files of its own that this program neither ships nor needs: message texts (XSTEP.us and SHAPE.us, in the
// folder CSF_XSMessage and CSF_SHMessage name, else in the current folder), resource and unit tables (CSF_<name>Defaults,
// CSF_<name>UserDefaults), and, where CSF_DEBUG_BOP is set, it even writes the shapes of a boolean operation that went wrong into that folder. The
// variables are those of any other program on the computer that uses OCCT, so they can lead anywhere, also into a network.
#pragma once

namespace hc::kernel {

// Takes these variables out of the environment of this process and tells the kernel its message texts are there already, so that it opens
// and writes no file by itself. To be called once at the start of the program, before the first use of the kernel and before other threads.
void keepKernelFromFiles();

} // namespace hc::kernel
