#include <cuda_runtime.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

#define CUDA_CHECK(call)                                                        \
  do {                                                                          \
    const cudaError_t error__ = (call);                                          \
    if (error__ != cudaSuccess) {                                                \
      throw std::runtime_error(std::string(#call) + ": " +                     \
                               cudaGetErrorString(error__));                     \
    }                                                                           \
  } while (false)

namespace {

constexpr int kBlockSize = 256;

__device__ float warp_sum(float value) {
  constexpr unsigned kFullMask = 0xffffffffu;
  for (int offset = warpSize / 2; offset > 0; offset /= 2) {
    value += __shfl_down_sync(kFullMask, value, offset);
  }
  return value;
}

__global__ void reduce_sum(const float* input, std::size_t count, float* output) {
  float local = 0.0f;
  const std::size_t first =
      static_cast<std::size_t>(blockIdx.x) * blockDim.x + threadIdx.x;
  const std::size_t stride =
      static_cast<std::size_t>(blockDim.x) * gridDim.x;

  for (std::size_t index = first; index < count; index += stride) {
    local += input[index];
  }

  local = warp_sum(local);

  __shared__ float warp_totals[32];
  const int lane = threadIdx.x & (warpSize - 1);
  const int warp = threadIdx.x / warpSize;
  if (lane == 0) {
    warp_totals[warp] = local;
  }
  __syncthreads();

  if (warp == 0) {
    const int warp_count = (blockDim.x + warpSize - 1) / warpSize;
    float block_total = lane < warp_count ? warp_totals[lane] : 0.0f;
    block_total = warp_sum(block_total);
    if (lane == 0) {
      atomicAdd(output, block_total);
    }
  }
}

std::vector<float> make_input(std::size_t count) {
  std::vector<float> values(count);
  std::uint32_t generator = 0x9e3779b9u ^ static_cast<std::uint32_t>(count);
  for (std::size_t index = 0; index < count; ++index) {
    generator = generator * 1664525u + 1013904223u;
    const int centered = static_cast<int>((generator >> 8) % 20001u) - 10000;
    values[index] = static_cast<float>(centered) * 0.0001f;
  }
  return values;
}

double reference_sum(const std::vector<float>& values) {
  double sum = 0.0;
  for (const float value : values) {
    sum += static_cast<double>(value);
  }
  return sum;
}

double absolute_reference_sum(const std::vector<float>& values) {
  double sum = 0.0;
  for (const float value : values) {
    sum += std::abs(static_cast<double>(value));
  }
  return sum;
}

double comparison_tolerance(
    const std::vector<float>& values,
    int grid_size) {
  const double magnitude = absolute_reference_sum(values);
  if (values.empty()) {
    return static_cast<double>(std::numeric_limits<float>::min());
  }

  const std::size_t safe_grid =
      static_cast<std::size_t>(std::max(1, grid_size));
  const std::size_t stride = safe_grid * static_cast<std::size_t>(kBlockSize);
  const std::size_t terms_per_thread =
      (values.size() + stride - 1) / stride;
  const std::size_t active_threads =
      std::min(values.size(), static_cast<std::size_t>(kBlockSize));
  const double block_tree_levels =
      std::ceil(std::log2(static_cast<double>(std::max<std::size_t>(1, active_threads))));
  // A value can pass through a per-thread serial sum, a block tree, and the
  // serialized order chosen for the block-level atomic additions. This is an
  // implementation-aware conservative path bound, not an assumed log2(n) tree.
  const double addition_bound =
      static_cast<double>(terms_per_thread - 1) +
      block_tree_levels +
      static_cast<double>(safe_grid);
  const double scaled_epsilon =
      addition_bound * static_cast<double>(std::numeric_limits<float>::epsilon());
  const double gamma =
      scaled_epsilon < 1.0
          ? scaled_epsilon / (1.0 - scaled_epsilon)
          : std::numeric_limits<double>::infinity();
  const double rounding_allowance = gamma * magnitude;
  // Global-memory FP32 atomic addition may flush each block's subnormal
  // contribution. Account for every block, plus one final subnormal result.
  const double atomic_ftz_allowance =
      (static_cast<double>(safe_grid) + 1.0) *
      static_cast<double>(std::numeric_limits<float>::min());
  return std::max(
      atomic_ftz_allowance,
      rounding_allowance);
}

void validate_input_contract(const std::vector<float>& values) {
  for (const float value : values) {
    if (!std::isfinite(value)) {
      throw std::runtime_error("test input contains a non-finite value");
    }
  }
  if (absolute_reference_sum(values) >
      static_cast<double>(std::numeric_limits<float>::max())) {
    throw std::runtime_error(
        "test input can overflow an FP32 partial sum under the lab contract");
  }
}

int choose_grid(std::size_t count) {
  if (count == 0) {
    return 0;
  }

  int device = 0;
  int sm_count = 0;
  CUDA_CHECK(cudaGetDevice(&device));
  CUDA_CHECK(
      cudaDeviceGetAttribute(&sm_count, cudaDevAttrMultiProcessorCount, device));

  const std::size_t required =
      (count + static_cast<std::size_t>(kBlockSize) - 1) / kBlockSize;
  // Eight blocks/SM is a measurement starting point, not a universal optimum.
  const std::size_t starting_cap =
      static_cast<std::size_t>(std::max(1, sm_count)) * 8;
  return static_cast<int>(std::min(required, starting_cap));
}

float run_reduction(const std::vector<float>& host_input) {
  if (host_input.empty()) {
    return 0.0f;
  }

  float* device_input = nullptr;
  float* device_output = nullptr;

  try {
    CUDA_CHECK(cudaMalloc(&device_input, host_input.size() * sizeof(float)));
    CUDA_CHECK(cudaMalloc(&device_output, sizeof(float)));
    CUDA_CHECK(cudaMemcpy(device_input, host_input.data(),
                          host_input.size() * sizeof(float),
                          cudaMemcpyHostToDevice));
    CUDA_CHECK(cudaMemset(device_output, 0, sizeof(float)));

    reduce_sum<<<choose_grid(host_input.size()), kBlockSize>>>(
        device_input, host_input.size(), device_output);
    CUDA_CHECK(cudaGetLastError());
    CUDA_CHECK(cudaDeviceSynchronize());

    float result = 0.0f;
    CUDA_CHECK(cudaMemcpy(&result, device_output, sizeof(float),
                          cudaMemcpyDeviceToHost));
    CUDA_CHECK(cudaFree(device_output));
    device_output = nullptr;
    CUDA_CHECK(cudaFree(device_input));
    device_input = nullptr;
    return result;
  } catch (...) {
    if (device_output) cudaFree(device_output);
    if (device_input) cudaFree(device_input);
    throw;
  }
}

void check_reduction(
    const std::string& label,
    const std::vector<float>& input,
    double tolerance_override = -1.0) {
  validate_input_contract(input);
  const double expected = reference_sum(input);
  const float actual = run_reduction(input);
  const double absolute_error =
      std::abs(static_cast<double>(actual) - expected);
  const double tolerance = tolerance_override >= 0.0
      ? tolerance_override
      : comparison_tolerance(input, input.empty() ? 0 : choose_grid(input.size()));

  if (!std::isfinite(actual) || absolute_error > tolerance) {
    throw std::runtime_error(
        "incorrect result for " + label +
        ": expected " + std::to_string(expected) + ", received " +
        std::to_string(actual) + ", tolerance " +
        std::to_string(tolerance));
  }

  std::cout << "PASS " << std::left << std::setw(20) << label << std::right
            << " result=" << std::setw(12) << actual
            << " |error|=" << absolute_error
            << " tolerance=" << tolerance << '\n';
}

void run_correctness_suite() {
  const std::vector<std::size_t> sizes = {
      0, 1, 31, 32, 33, 255, 256, 257, 65537, 1'000'003};

  for (const std::size_t count : sizes) {
    check_reduction("n=" + std::to_string(count), make_input(count));
  }

  check_reduction(
      "exact coverage",
      std::vector<float>(1'000'003, 1.0f),
      0.0);
  check_reduction(
      "cancellation",
      {100'000'000.0f, 1.0f, -100'000'000.0f, 3.25f, -3.0f, 0.125f});
  check_reduction(
      "mixed exponents",
      {1.0e-20f, 3.0e-10f, -2.0e-10f, 7.0f, -6.5f, 0.03125f});
  check_reduction(
      "atomic subnormals",
      std::vector<float>(
          768,
          std::numeric_limits<float>::min() / 512.0f));
  const float large = std::numeric_limits<float>::max() / 64.0f;
  check_reduction(
      "large finite",
      {large, large / 2.0f, -large, -large / 4.0f, 16.0f});
}

void run_benchmark() {
  constexpr std::size_t kCount = 1u << 24;
  constexpr int kWarmups = 5;
  constexpr int kRepeats = 100;

  // Every intermediate sum is an integer in [0, 2^24], where FP32 represents
  // each integer exactly. The performance loop therefore keeps an exact
  // correctness gate instead of relying on a broad numerical tolerance.
  const std::vector<float> input(kCount, 1.0f);
  float* device_input = nullptr;
  float* device_output = nullptr;
  cudaEvent_t start = nullptr;
  cudaEvent_t stop = nullptr;

  try {
    CUDA_CHECK(cudaMalloc(&device_input, input.size() * sizeof(float)));
    CUDA_CHECK(cudaMalloc(
        &device_output, static_cast<std::size_t>(kRepeats) * sizeof(float)));
    CUDA_CHECK(cudaMemcpy(device_input, input.data(),
                          input.size() * sizeof(float),
                          cudaMemcpyHostToDevice));
    CUDA_CHECK(cudaMemset(
        device_output, 0, static_cast<std::size_t>(kRepeats) * sizeof(float)));
    CUDA_CHECK(cudaEventCreate(&start));
    CUDA_CHECK(cudaEventCreate(&stop));

    const int grid = choose_grid(input.size());
    for (int iteration = 0; iteration < kWarmups; ++iteration) {
      reduce_sum<<<grid, kBlockSize>>>(device_input, input.size(), device_output);
    }
    CUDA_CHECK(cudaGetLastError());
    CUDA_CHECK(cudaDeviceSynchronize());
    CUDA_CHECK(cudaMemset(
        device_output, 0, static_cast<std::size_t>(kRepeats) * sizeof(float)));

    CUDA_CHECK(cudaEventRecord(start));
    for (int iteration = 0; iteration < kRepeats; ++iteration) {
      reduce_sum<<<grid, kBlockSize>>>(
          device_input, input.size(), device_output + iteration);
    }
    CUDA_CHECK(cudaEventRecord(stop));
    CUDA_CHECK(cudaEventSynchronize(stop));
    CUDA_CHECK(cudaGetLastError());

    float total_ms = 0.0f;
    CUDA_CHECK(cudaEventElapsedTime(&total_ms, start, stop));
    std::vector<float> results(kRepeats);
    CUDA_CHECK(cudaMemcpy(
        results.data(), device_output,
        static_cast<std::size_t>(kRepeats) * sizeof(float),
        cudaMemcpyDeviceToHost));
    const double expected = reference_sum(input);
    constexpr double tolerance = 0.0;
    double maximum_error = 0.0;
    for (const float result : results) {
      maximum_error = std::max(
          maximum_error,
          std::abs(static_cast<double>(result) - expected));
      if (!std::isfinite(result) ||
          std::abs(static_cast<double>(result) - expected) > tolerance) {
        throw std::runtime_error(
            "benchmark result failed the correctness gate");
      }
    }
    const double average_ms = total_ms / kRepeats;
    const double bytes_per_second =
        (static_cast<double>(kCount) * sizeof(float)) / (average_ms * 1.0e-3);

    cudaDeviceProp properties{};
    int device = 0;
    CUDA_CHECK(cudaGetDevice(&device));
    CUDA_CHECK(cudaGetDeviceProperties(&properties, device));

    std::cout << "\nBenchmark (kernel only; one validated output per repeat)\n"
              << "GPU: " << properties.name << '\n'
              << "n: " << kCount << ", block: " << kBlockSize
              << ", grid: " << grid << '\n'
              << "mean of " << kRepeats << " event-timed launches: "
              << average_ms << " ms\n"
              << "effective input-read throughput on this warmed working set: "
              << bytes_per_second / 1.0e9 << " GB/s\n"
              << "maximum correctness error: " << maximum_error
              << " (tolerance " << tolerance << ")\n"
              << "This is not a DRAM-bandwidth claim; confirm cache/DRAM traffic "
                 "with Nsight Compute.\n";

    CUDA_CHECK(cudaEventDestroy(stop));
    stop = nullptr;
    CUDA_CHECK(cudaEventDestroy(start));
    start = nullptr;
    CUDA_CHECK(cudaFree(device_output));
    device_output = nullptr;
    CUDA_CHECK(cudaFree(device_input));
    device_input = nullptr;
  } catch (...) {
    if (stop) cudaEventDestroy(stop);
    if (start) cudaEventDestroy(start);
    if (device_output) cudaFree(device_output);
    if (device_input) cudaFree(device_input);
    throw;
  }
}

}  // namespace

int main(int argc, char** argv) {
  try {
    run_correctness_suite();
    if (argc == 2 && std::string(argv[1]) == "--benchmark") {
      run_benchmark();
    } else if (argc > 1) {
      std::cerr << "Usage: " << argv[0] << " [--benchmark]\n";
      return EXIT_FAILURE;
    }
    return EXIT_SUCCESS;
  } catch (const std::exception& error) {
    std::cerr << "FAIL: " << error.what() << '\n';
    return EXIT_FAILURE;
  }
}
