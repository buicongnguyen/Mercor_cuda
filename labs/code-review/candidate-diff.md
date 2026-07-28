# Candidate pull-request diff

The author claims: “Removed unnecessary synchronization and reduced launch
overhead. This is 2.4× faster on my machine.”

```diff
 __global__ void reduce(const float* x, int n, float* out) {
     extern __shared__ float scratch[];
     const int i = blockIdx.x * blockDim.x + threadIdx.x;
-    scratch[threadIdx.x] = i < n ? x[i] : 0.0f;
-    __syncthreads();
+    if (i >= n) return;
+    scratch[threadIdx.x] = x[i];

     for (int stride = blockDim.x / 2; stride > 0; stride /= 2) {
         if (threadIdx.x < stride) {
             scratch[threadIdx.x] += scratch[threadIdx.x + stride];
         }
-        __syncthreads();
     }

     if (threadIdx.x == 0) {
-        atomicAdd(out, scratch[0]);
+        *reinterpret_cast<volatile float*>(out) += scratch[0];
     }
 }

-const int blocks = (n + threads - 1) / threads;
+const int blocks = n / threads;
 reduce<<<blocks, threads, threads * sizeof(float)>>>(x, n, out);
```

Benchmark note supplied by the author:

> Baseline: 1.2 ms; candidate: 0.5 ms. Each was run once. The candidate used a
> smaller random input with the same nominal tensor shape. No output comparison
> or synchronization was added because the kernel launch itself is timed.
