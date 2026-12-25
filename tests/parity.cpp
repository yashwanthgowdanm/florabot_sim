// Reads test cases from stdin, prints the C++ core's answers. Driven by tests/run.js.
#define FLORA_REAL double
#include "../firmware/include/florabot_core.hpp"
#include <cstdio>
#include <cstring>
using namespace flora;
static double num() { double v = 0; if (scanf("%lf", &v) != 1) v = 0; return v; }
static int whole() { int v = 0; if (scanf("%d", &v) != 1) v = 0; return v; }
int main() {
  char op[16]; Memory mem; EKF ekf; std::vector<uint8_t> g; int W = 0, H = 0;
  while (scanf("%15s", op) == 1) {
    double a[9];
    const auto read = [&](int n) { for (int i = 0; i < n; i++) a[i] = num(); };
    if (!strcmp(op, "soil")) { read(5); printf("%.12g\n", soilStep(a[0], a[1], envFactor(a[2]), a[3], a[4])); }
    else if (!strcmp(op, "head")) { read(7); const double e = headingError(a[0], a[1], a[2], a[3], a[4]); printf("%.12g %.12g\n", e, headingCommand(e, a[5], a[6])); }
    else if (!strcmp(op, "reset")) mem = Memory();
    else if (!strcmp(op, "fsm")) { read(9); printf("%d\n", decide({a[0] != 0, a[1], a[2], a[3], a[4], a[5]}, {a[6], 20, 97, a[7] != 0, a[8] != 0}, mem)); }
    else if (!strcmp(op, "emo")) { read(7); const Emotion e = emotion(State(int(a[0])), a[1], a[2], a[3], a[4], a[5], a[6]); printf("%.12g %.12g\n", e.valence, e.arousal); }
    else if (!strcmp(op, "eset")) { read(4); ekf.set(a[0], a[1], a[2], a[3]); }
    else if (!strcmp(op, "epre")) { read(4); ekf.predict(a[0], a[1], a[2], a[3]); printf("%.12g %.12g %.12g %.12g\n", ekf.x[0], ekf.x[1], ekf.x[2], ekf.spread()); }
    else if (!strcmp(op, "ecor")) { read(6); const int k = ekf.correct(a[0], a[1], a[2], a[3], a[4], a[5]); printf("%.12g %.12g %.12g %.12g %d\n", ekf.x[0], ekf.x[1], ekf.x[2], ekf.spread(), k); }
    else if (!strcmp(op, "fix")) { read(8); double o[3] = {0, 0, 0}; const int k = twoTagFix(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], o); printf("%d %.12g %.12g %.12g\n", k, o[0], o[1], o[2]); }
    else if (!strcmp(op, "grid")) { W = whole(); H = whole(); g.resize(W * H); for (auto& c : g) { char b = 0; if (scanf(" %c", &b) == 1) c = b == '1'; } }
    else if (!strcmp(op, "plan")) { Cell p0, p1; p0.x = whole(); p0.y = whole(); p1.x = whole(); p1.y = whole(); const auto p = plan(g.data(), W, H, p0, p1); double L = 0; for (size_t i = 1; i < p.size(); i++) L += std::hypot(p[i].x - p[i-1].x, p[i].y - p[i-1].y); printf("%d %.6g\n", int(p.size() > 0), L); }
  }
}
