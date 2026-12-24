#pragma once

// Atomic operations for the render core.
//
// Cycles includes a header with this name for its CPU code. The copy that comes with the Cycles sources is under
// GPL-2.0-or-later, which must not become part of HalfCube. This file is an independent implementation of the functions
// Cycles calls, written from their call sites. render/CMakeLists.txt puts this folder in front of the include path, and
// render/scripts/check-licences.mjs fails when a compiled file still read the other header.
//
// All functions are force-inlined and use intrinsics only. Cycles compiles the same code for several instruction sets; a
// shared inline function (such as the members of std::atomic_ref) could be taken from the AVX2 copy and then run on a
// processor without AVX2.

// Cycles uses assert() without including it, trusting this header to do so.
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstring>

#if defined(_MSC_VER)
#  include <intrin.h>
#  define HC_ATOMIC_INLINE static __forceinline
#else
#  define HC_ATOMIC_INLINE static inline __attribute__((always_inline))
#endif

static_assert(sizeof(size_t) == 8, "the render core is built for 64-bit processors only");
static_assert(sizeof(unsigned int) == 4 && sizeof(float) == 4, "unexpected type sizes");

// ---------------------------------------------------------------- 32-bit integers

// Returns the value before the addition. Adding a negative number wraps as unsigned arithmetic does.
HC_ATOMIC_INLINE uint32_t atomic_fetch_and_add_uint32(uint32_t *p, uint32_t x)
{
#if defined(_MSC_VER)
  return (uint32_t)_InterlockedExchangeAdd((volatile long *)p, (long)x);
#else
  return __atomic_fetch_add(p, x, __ATOMIC_SEQ_CST);
#endif
}

HC_ATOMIC_INLINE uint32_t atomic_fetch_and_sub_uint32(uint32_t *p, uint32_t x)
{
  return atomic_fetch_and_add_uint32(p, 0u - x);
}

HC_ATOMIC_INLINE uint32_t atomic_fetch_and_or_uint32(uint32_t *p, uint32_t x)
{
#if defined(_MSC_VER)
  return (uint32_t)_InterlockedOr((volatile long *)p, (long)x);
#else
  return __atomic_fetch_or(p, x, __ATOMIC_SEQ_CST);
#endif
}

// Stores next when *p equals expected. Returns the value found, which equals expected exactly when it was replaced.
HC_ATOMIC_INLINE uint32_t atomic_cas_uint32(uint32_t *p, uint32_t expected, uint32_t next)
{
#if defined(_MSC_VER)
  return (uint32_t)_InterlockedCompareExchange((volatile long *)p, (long)next, (long)expected);
#else
  __atomic_compare_exchange_n(p, &expected, next, false, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST);
  return expected;
#endif
}

HC_ATOMIC_INLINE uint32_t atomic_load_uint32(const uint32_t *p)
{
#if defined(_MSC_VER)
  const uint32_t value = (uint32_t)__iso_volatile_load32((const volatile int *)p);
  _ReadWriteBarrier();
  return value;
#else
  return __atomic_load_n(p, __ATOMIC_SEQ_CST);
#endif
}

HC_ATOMIC_INLINE void atomic_store_uint32(uint32_t *p, uint32_t x)
{
#if defined(_MSC_VER)
  _InterlockedExchange((volatile long *)p, (long)x);
#else
  __atomic_store_n(p, x, __ATOMIC_SEQ_CST);
#endif
}

// Returns the value after the addition.
HC_ATOMIC_INLINE unsigned int atomic_add_and_fetch_u(unsigned int *p, unsigned int x)
{
  return atomic_fetch_and_add_uint32(p, x) + x;
}

// ---------------------------------------------------------------- size_t

HC_ATOMIC_INLINE size_t atomic_add_and_fetch_z(size_t *p, size_t x)
{
#if defined(_MSC_VER)
  return (size_t)_InterlockedExchangeAdd64((volatile long long *)p, (long long)x) + x;
#else
  return __atomic_add_fetch(p, x, __ATOMIC_SEQ_CST);
#endif
}

HC_ATOMIC_INLINE size_t atomic_sub_and_fetch_z(size_t *p, size_t x)
{
  return atomic_add_and_fetch_z(p, (size_t)0 - x);
}

HC_ATOMIC_INLINE size_t atomic_cas_z(size_t *p, size_t expected, size_t next)
{
#if defined(_MSC_VER)
  return (size_t)_InterlockedCompareExchange64((volatile long long *)p, (long long)next, (long long)expected);
#else
  __atomic_compare_exchange_n(p, &expected, next, false, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST);
  return expected;
#endif
}

// Raises *p to x when x is larger. Returns the value before.
HC_ATOMIC_INLINE size_t atomic_fetch_and_update_max_z(size_t *p, size_t x)
{
  size_t seen = atomic_cas_z(p, 0, 0);
  while (seen < x) {
    const size_t found = atomic_cas_z(p, seen, x);
    if (found == seen) {
      break;
    }
    seen = found;
  }
  return seen;
}

// ---------------------------------------------------------------- float

// Compares the bit patterns, so NaN and signed zero behave like any other value. Returns the value found.
HC_ATOMIC_INLINE float atomic_cas_float(float *p, float expected, float next)
{
  uint32_t expected_bits, next_bits;
  memcpy(&expected_bits, &expected, sizeof(expected_bits));
  memcpy(&next_bits, &next, sizeof(next_bits));
  const uint32_t found_bits = atomic_cas_uint32((uint32_t *)p, expected_bits, next_bits);
  float found;
  memcpy(&found, &found_bits, sizeof(found));
  return found;
}

// Returns the value after the addition.
HC_ATOMIC_INLINE float atomic_add_and_fetch_fl(float *p, float x)
{
  uint32_t seen_bits = atomic_load_uint32((const uint32_t *)p);
  for (;;) {
    float seen;
    memcpy(&seen, &seen_bits, sizeof(seen));
    const float sum = seen + x;
    uint32_t sum_bits;
    memcpy(&sum_bits, &sum, sizeof(sum_bits));
    const uint32_t found_bits = atomic_cas_uint32((uint32_t *)p, seen_bits, sum_bits);
    if (found_bits == seen_bits) {
      return sum;
    }
    seen_bits = found_bits;
  }
}
