// FloraBot core: the robot's brain, free of any hardware calls.
// Mirrors js/core.js line for line in behaviour; `npm test` checks that both
// give the same answers. Equation numbers refer to the FloraBot paper.
#pragma once
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <vector>

namespace flora {

#ifndef FLORA_REAL
#define FLORA_REAL float   // tests build with double
#endif
using real = FLORA_REAL;
constexpr real kPi = real(3.14159265358979323846);

inline real clampr(real v, real lo, real hi) { return std::max(lo, std::min(hi, v)); }

struct Profile { const char* name; real k, thirst, dli, express; };
// First three rows: k and thirst from Table I. The rest are design defaults.
static const Profile kProfiles[] = {
  {"Snake plant",   0.5f,  15, 2.0f, 0.5f},
  {"Golden pothos", 1.0f,  30, 3.0f, 1.0f},
  {"Peace lily",    1.8f,  50, 2.5f, 1.6f},
  {"Boston fern",   2.2f,  55, 3.0f, 1.4f},
  {"Cactus",        0.25f,  8, 6.0f, 0.3f},
};
constexpr int kProfileCount = sizeof(kProfiles) / sizeof(kProfiles[0]);

enum State : uint8_t { FAULT, CRITICAL, DISTRESS, DORMANT, SUNSEEK, NOMINAL };
static const char* const kStateNames[] = {"Fault", "Critical", "Distress", "Dormant", "Sun-seeking", "Nominal"};

// ---- biology ----
inline real envFactor(real tempC) { return clampr(std::pow(real(1.045), tempC - 22), real(0.5), real(2.2)); }
inline real soilStep(real S, real k, real alpha, real hours, real dnom = 50) {  // eq. (5), (6)
  return clampr(S - dnom / 24 * k * alpha * hours, 0, 100);
}

// ---- motion ----
inline real wrap(real a) { return std::atan2(std::sin(a), std::cos(a)); }                 // eq. (13)
inline real headingError(real x, real y, real th, real gx, real gy) {                      // eq. (12)
  return wrap(std::atan2(gy - y, gx - x) - th);
}
inline real headingCommand(real e, real kp, real wMax) { return clampr(kp * e, -wMax, wMax); }  // eq. (14)

// ---- decisions ----
struct Memory { bool charge = false, thirst = false, sun = false; };
struct Inputs { bool fault; real B, S, hour, lightLag, morning; };
struct Config { real thirst, battLow, battFull; bool quiet, paper; };

inline State decide(const Inputs& in, const Config& c, Memory& m) {
  const bool night = in.hour >= 21 || in.hour < 6;
  if (in.B < c.battLow) m.charge = true; else if (in.B >= c.battFull) m.charge = false;

  // ask in the evening for water that would otherwise run out overnight
  const bool evening = !c.paper && c.quiet && in.hour >= real(19.5) && in.hour < 21;
  if (in.S < c.thirst || (evening && in.morning < c.thirst && in.S < 80)) m.thirst = true;
  else if (in.S >= std::min(c.thirst + 12, real(95)) && !(evening && in.S < 80)) m.thirst = false;

  if (c.paper) {                                   // eq. (8) to (11), as published
    if (m.charge) return CRITICAL;
    if (in.S < c.thirst) return DISTRESS;
    return night ? DORMANT : NOMINAL;
  }
  if (in.lightLag > real(0.12) && in.hour >= 7 && in.hour < real(18.5)) m.sun = true;
  else if (in.lightLag < real(0.02) || in.hour >= 19 || in.hour < real(6.5)) m.sun = false;

  if (in.fault) return FAULT;
  if (m.charge) return CRITICAL;
  const bool urgent = in.S < c.thirst * real(0.6);
  if (m.thirst && (!night || !c.quiet || urgent)) return DISTRESS;
  if (night) return DORMANT;
  return m.sun ? SUNSEEK : NOMINAL;
}

// ---- emotion ----
struct Emotion { real valence, arousal; };
inline Emotion emotion(State s, real B, real S, real lightLag, real joy, real thirst, real express) {
  const real water = clampr((thirst + 10 - S) / (thirst + 10), 0, 1);
  const real power = clampr((30 - B) / 30, 0, 1);
  const real light = clampr(lightLag, 0, 1) * real(0.4);
  const real need = clampr(std::max(water, std::max(power, light)) * (real(0.6) + real(0.8) * express), 0, 1);
  Emotion e{clampr(real(0.55) + real(0.45) * joy - real(1.7) * need, -1, 1),
            clampr(real(0.32) + real(0.6) * need + real(0.4) * joy, 0, 1)};
  if (s == DORMANT) e.arousal = real(0.05);
  if (s == FAULT) { e.valence = real(-0.6); e.arousal = 1; }
  return e;
}

// ---- localisation ----
class EKF {
 public:
  real x[3] = {0, 0, 0};
  real P[9] = {real(1e-4), 0, 0, 0, real(1e-4), 0, 0, 0, real(1e-4)};
  void set(real px, real py, real th, real s) {
    x[0] = px; x[1] = py; x[2] = th;
    for (real& v : P) v = 0;
    P[0] = P[4] = P[8] = s * s;
  }
  void loosen(real s) { const real q = s * s; P[0] += q; P[4] += q; P[8] += q; }
  real spread() const { return std::sqrt(std::max(P[0], real(0)) + std::max(P[4], real(0))); }

  void predict(real ds, real dth, real qd, real qa) {
    const real m = x[2] + dth / 2, c = std::cos(m), s = std::sin(m);
    x[0] += ds * c; x[1] += ds * s; x[2] = wrap(x[2] + dth);
    const real a = -ds * s, b = ds * c;
    const real p02 = P[2] + a * P[8], p12 = P[5] + b * P[8];
    const real p00 = P[0] + a * P[6] + a * p02, p01 = P[1] + a * P[7] + b * p02, p11 = P[4] + b * P[7] + b * p12;
    const real sd = qd * std::fabs(ds), sa = qa * std::fabs(dth) + real(0.5) * qd * std::fabs(ds);
    const real p22 = P[8] + sa * sa + real(1e-10);
    P[0] = p00 + sd * sd + real(1e-10); P[1] = P[3] = p01; P[2] = P[6] = p02;
    P[4] = p11 + sd * sd + real(1e-10); P[5] = P[7] = p12; P[8] = p22;
  }
  // range (m) and bearing (rad) to a wall tag at (tx, ty); false if rejected as implausible
  bool correct(real tx, real ty, real range, real bearing, real sr, real sb) {
    real dx = tx - x[0], dy = ty - x[1];
    const real r = std::max(std::hypot(dx, dy), real(0.05));
    if (std::fabs(wrap(bearing - wrap(std::atan2(dy, dx) - x[2]))) > real(1.6)) return false;
    const real h1[3] = {-dx / r, -dy / r, 0};
    const bool ok = scalar(h1, range - r, sr * sr);
    dx = tx - x[0]; dy = ty - x[1];
    const real q = std::max(dx * dx + dy * dy, real(0.0025));
    const real h2[3] = {dy / q, -dx / q, -1};
    return scalar(h2, wrap(bearing - wrap(std::atan2(dy, dx) - x[2])), sb * sb) && ok;
  }

 private:
  bool scalar(const real H[3], real innov, real R) {
    real PH[3], N[9];
    for (int i = 0; i < 3; i++) PH[i] = P[i * 3] * H[0] + P[i * 3 + 1] * H[1] + P[i * 3 + 2] * H[2];
    const real S = H[0] * PH[0] + H[1] * PH[1] + H[2] * PH[2] + R;
    if (innov * innov / S > 25) return false;
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) N[i * 3 + j] = P[i * 3 + j] - PH[i] / S * PH[j];
    for (int i = 0; i < 3; i++) x[i] += PH[i] / S * innov;
    x[2] = wrap(x[2]);
    std::copy(N, N + 9, P);
    return true;
  }
};

// Where am I, from nothing? Two different tags, each noted in the wheel-odometry
// frame (ux, uy), fix the full pose: world = (out[0], out[1]) + R(out[2]) * odometry.
inline bool twoTagFix(real ax, real ay, real aux, real auy, real bx, real by, real bux, real buy, real out[3]) {
  const real wx = bx - ax, wy = by - ay, ux = bux - aux, uy = buy - auy, L = std::hypot(wx, wy), M = std::hypot(ux, uy);
  if (L < real(0.8) || std::fabs(L - M) > real(0.12) * L + real(0.05)) return false;
  const real t = wrap(std::atan2(wy, wx) - std::atan2(uy, ux)), c = std::cos(t), s = std::sin(t);
  out[0] = ax - (c * aux - s * auy); out[1] = ay - (s * aux + c * auy); out[2] = t;
  return true;
}

// ---- route planning: A* on an occupancy grid, then string-pulling ----
struct Cell { int x, y; };

inline bool lineFree(const uint8_t* g, int W, int H, Cell a, Cell b) {
  const int n = std::max(1, int(std::ceil(std::hypot(double(b.x - a.x), double(b.y - a.y)) * 3)));
  for (int i = 0; i <= n; i++) {
    const int x = int(std::floor(a.x + double(b.x - a.x) * i / n + 0.5)), y = int(std::floor(a.y + double(b.y - a.y) * i / n + 0.5));
    if (x < 0 || y < 0 || x >= W || y >= H || g[y * W + x]) return false;
  }
  return true;
}

inline bool nearestFree(const uint8_t* g, int W, int H, Cell& c) {
  c.x = std::max(0, std::min(W - 1, c.x)); c.y = std::max(0, std::min(H - 1, c.y));
  if (!g[c.y * W + c.x]) return true;
  for (int r = 1; r < std::max(W, H); r++) {
    long bd = 1000000000L; Cell best{-1, -1};
    for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) {
      if (std::max(std::abs(i), std::abs(j)) != r) continue;
      const int a = c.x + i, b = c.y + j;
      if (a < 0 || b < 0 || a >= W || b >= H || g[b * W + a]) continue;
      const long d = long(i) * i + long(j) * j;
      if (d < bd) { bd = d; best = {a, b}; }
    }
    if (best.x >= 0) { c = best; return true; }
  }
  return false;
}

// Corners of a free route from s to t; empty when there is none.
inline std::vector<Cell> plan(const uint8_t* g, int W, int H, Cell s, Cell t) {
  std::vector<Cell> out;
  if (!nearestFree(g, W, H, s) || !nearestFree(g, W, H, t)) return out;
  const int N = W * H, start = s.y * W + s.x, goal = t.y * W + t.x;
  using Node = std::pair<float, int>;
  std::vector<float> cost(N, 1e30f); std::vector<int16_t> from(N, -1); std::vector<uint8_t> done(N, 0);
  std::vector<Node> heap;
  const auto cmp = [](const Node& a, const Node& b) { return a > b; };
  const auto h = [&](int i) { const int dx = std::abs(i % W - t.x), dy = std::abs(i / W - t.y); return std::max(dx, dy) + 0.41421356f * std::min(dx, dy); };
  cost[start] = 0; heap.push_back({h(start), start});
  while (!heap.empty()) {
    std::pop_heap(heap.begin(), heap.end(), cmp);
    const int c = heap.back().second; heap.pop_back();
    if (done[c]) continue;
    done[c] = 1;
    if (c == goal) break;
    const int cx = c % W, cy = c / W;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      if (!i && !j) continue;
      const int nx = cx + i, ny = cy + j;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const int n = ny * W + nx;
      if (g[n] || done[n] || (i && j && (g[cy * W + nx] || g[ny * W + cx]))) continue;
      const float q = cost[c] + (i && j ? 1.41421356f : 1.f);
      if (q < cost[n] - 1e-4f) { cost[n] = q; from[n] = int16_t(c); heap.push_back({q + h(n), n}); std::push_heap(heap.begin(), heap.end(), cmp); }
    }
  }
  if (!done[goal]) return out;
  std::vector<Cell> cells;
  for (int c = goal; c != -1; c = from[c]) cells.push_back({c % W, c / W});
  std::reverse(cells.begin(), cells.end());
  out.push_back(cells[0]);
  for (size_t a = 0; a + 1 < cells.size();) {
    size_t b = cells.size() - 1;
    while (b > a + 1 && !lineFree(g, W, H, cells[a], cells[b])) b--;
    out.push_back(cells[b]); a = b;
  }
  return out;
}

}  // namespace flora
