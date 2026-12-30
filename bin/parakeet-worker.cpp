// Speech to text with NVIDIA's Parakeet model, for Nimbus dictation. Built by bin/install-parakeet.sh against whisper.cpp's
// parakeet library; started and stopped by parakeet.js. It opens no network port and writes no files.
// In:  a 4-byte little-endian byte count, then that much 16 kHz mono 16-bit audio. Repeats until the input closes.
// Out: "ready", then one line per clip: "+" and the text, or "-" if it failed.
#include "ggml-backend.h"
#include "parakeet.h"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

static void quiet(enum ggml_log_level, const char *, void *) {}

int main(int argc, char ** argv) {
  if (argc < 3) { fprintf(stderr, "usage: parakeet-worker MODEL THREADS\n"); return 2; }
  parakeet_log_set(quiet, nullptr);
  ggml_backend_load_all();
  auto cp = parakeet_context_default_params();
  cp.use_gpu = false;
  parakeet_context * ctx = parakeet_init_from_file_with_params(argv[1], cp);
  if (!ctx) { fprintf(stderr, "could not load %s\n", argv[1]); return 1; }
  puts("ready"); fflush(stdout);
  uint32_t n;
  while (fread(&n, 4, 1, stdin) == 1) {
    if (n > 32000u * 600) return 3; // over 10 minutes: not something Nimbus sends
    std::vector<int16_t> pcm(n / 2);
    if (fread(pcm.data(), 2, pcm.size(), stdin) != pcm.size()) break;
    std::vector<float> audio(pcm.size());
    for (size_t i = 0; i < pcm.size(); i++) audio[i] = pcm[i] / 32768.f;
    auto p = parakeet_full_default_params(PARAKEET_SAMPLING_GREEDY);
    p.n_threads = atoi(argv[2]);
    std::string out = "-";
    if (parakeet_full(ctx, p, audio.data(), (int) audio.size()) == 0) {
      out = "+";
      for (int i = 0; i < parakeet_full_n_segments(ctx); i++) { if (i) out += ' '; out += parakeet_full_get_segment_text(ctx, i); }
    }
    for (char & c : out) if (c == '\n' || c == '\r') c = ' ';
    puts(out.c_str()); fflush(stdout);
  }
  parakeet_free(ctx);
  return 0;
}
