// The envelope graph's entry points: one EnvelopeSlot per operator, holding its
// reference curve, the curves of the notes sounding on it, and its drag handles.
#include <emscripten/bind.h>
#include <ym2612_eg/ym2612_eg.hpp>

#include <optional>
#include <vector>

namespace {

using namespace ym2612_eg::graph;
using emscripten::val;
using ym2612_eg::NotePitch;
using ym2612_eg::OperatorParams;

/// The least room left between two handle dots, in pixels.
constexpr float kHandleGap = 2.0f;

/// The FmOperator property each HandleField sets.
constexpr const char *kFieldNames[] = {"attack_rate",   "decay_rate",
                                       "sustain_level", "sustain_rate",
                                       "release_rate",  "total_level"};

const char *name_of(HandleField field) {
  return kFieldNames[static_cast<int>(field)];
}

/// The register that shapes each EgPhase of the held trace.
constexpr HandleField kPhaseFields[] = {HandleField::AttackRate,
                                        HandleField::DecayRate,
                                        HandleField::SustainRate};

/// Voice curves that may still be built this frame, over all slots.
int frame_budget = 1;
void begin_frame() { frame_budget = 1; }

bool expired(double since_off_ms) { return voice_expired(since_off_ms); }

class EnvelopeSlot {
public:
  /// `min_span_ms` is the axis being drawn.
  void set(const OperatorParams &params, NotePitch pitch, double min_span_ms) {
    params_ = params;
    pitch_ = pitch;
    curve_ = &reference_.get(params_, pitch_, min_span_ms);
  }

  val curve() const {
    val out = val::object();
    out.set("spanMs", curve_->span_ms);
    out.set("peakOut", curve_->peak_out);
    out.set("sustainOut", curve_->sustain_out);
    out.set("warning", curve_->warning);
    return out;
  }

  /// Where a note is on its own curve; null until that curve has been built.
  val cursor(NotePitch note, double since_on_ms, double since_off_ms,
             double span_ms) {
    const EnvelopeCurve *curve = voice_curve(note, frame_budget);
    if (curve == nullptr) {
      return val::null();
    }
    const VoiceCursor at =
        cursor_for_voice(*curve, since_on_ms, since_off_ms, span_ms);
    const VoiceVisibility seen = voice_visibility(at, span_ms);
    val out = val::object();
    out.set("ms", at.ms);
    out.set("releaseFromMs", at.release_from_ms);
    out.set("releaseOriginMs", at.release_origin_ms);
    out.set("heldToMs", at.held_to_ms);
    out.set("sharesReference", curve == curve_);
    out.set("fade", seen.fade);
    out.set("finished", seen.finished);
    out.set("cursorOnAxis", seen.cursor_on_axis);
    return out;
  }

  /// The held trace up to `to_ms`, and the stretch of it each phase owns.
  val held_trace(double span_ms, double to_ms, std::optional<NotePitch> note) {
    path_.clear();
    PhaseRuns phases;
    if (const EnvelopeCurve *curve = built_curve(note)) {
      build_trace_path(path_, curve->held, curve->held_tail_slope, span_ms, 0.0,
                       to_ms);
      phases = held_phase_runs(*curve, path_);
    }
    val runs = val::array();
    for (int i = 0; i < phases.count; ++i) {
      const PhaseRun &phase = phases.items[i];
      val run = val::object();
      run.set("key", name_of(kPhaseFields[static_cast<int>(phase.phase)]));
      run.set("first", phase.first);
      run.set("count", phase.count);
      runs.set(i, run);
    }
    val out = val::object();
    out.set("runs", runs);
    out.set("vertices", vertices());
    return out;
  }

  /// The release from `from_ms` on, drawn at `origin_ms` and up to `to_ms`.
  val release_trace(double span_ms, double from_ms, double origin_ms,
                    double to_ms, std::optional<NotePitch> note) {
    path_.clear();
    if (const EnvelopeCurve *curve = built_curve(note)) {
      build_trace_path(path_, curve->release, curve->release_tail_slope,
                       span_ms, from_ms, to_ms, origin_ms - from_ms);
    }
    return vertices();
  }

  /// Lays the handles out on `plot`, which nearest() and grab() then answer for.
  val handles(const PlotArea &plot) {
    HandleMetrics metrics;
    metrics.gap = kHandleGap;
    layout_ = handle_layout(*curve_, plot, metrics);
    val out = val::array();
    for (int i = 0; i < kHandleCount; ++i) {
      val item = val::object();
      item.set("shown", layout_.items[i].shown);
      item.set("x", layout_.items[i].pos.x);
      item.set("y", layout_.items[i].pos.y);
      out.set(i, item);
    }
    return out;
  }

  int nearest(float x, float y) const {
    return nearest_handle(layout_, Point{x, y});
  }

  /// Holds the handle and the plot it stands on; false if it is not shown.
  bool grab(int handle) {
    grab_ = grab_handle(layout_, static_cast<HandleIndex>(handle));
    return grab_.grabbed.shown;
  }

  /// The registers the pointer's travel since the grab asks for.
  val drag(float moved_x, float moved_y) const {
    const HandleEdit edit =
        drag_handle(grab_, params_, pitch_, Point{moved_x, moved_y});
    val out = val::object();
    for (int i = 0; i < edit.count; ++i) {
      out.set(name_of(edit.writes[i].field), edit.writes[i].value);
    }
    return out;
  }

private:
  const EnvelopeCurve *voice_curve(NotePitch note, int &budget) {
    return voices_.get(params_, note, *curve_, pitch_, budget);
  }

  /// The reference curve, or a note's if it has been built.
  const EnvelopeCurve *built_curve(std::optional<NotePitch> note) {
    int no_budget = 0;
    return note ? voice_curve(*note, no_budget) : curve_;
  }

  /// {ms, out} of each vertex of `path_`: a view of the heap.
  val vertices() const {
    static_assert(sizeof(TraceVertex) == 2 * sizeof(double));
    return val(emscripten::typed_memory_view(
        path_.size() * 2, reinterpret_cast<const double *>(path_.data())));
  }

  EnvelopeCurveCache reference_;
  VoiceCurveCache voices_;
  OperatorParams params_{};
  NotePitch pitch_{};
  const EnvelopeCurve *curve_ = nullptr;
  std::vector<TraceVertex> path_;
  EnvelopeHandles layout_;
  HandleGrab grab_;
};

/// The registers a handle sets, across then down.
val handle_keys(int handle) {
  val out = val::array();
  const HandleFields fields = handle_fields(static_cast<HandleIndex>(handle));
  for (const auto &field : {fields.across, fields.down}) {
    if (field) {
      out.call<void>("push", val(name_of(*field)));
    }
  }
  return out;
}

// OperatorParams keeps the SSG-EG switch and type in one register value, which
// starts at 0.
bool ssg_enable(const OperatorParams &op) { return (op.ssg & 8) != 0; }
void set_ssg_enable(OperatorParams &op, bool on) { op.ssg |= on ? 8 : 0; }
int ssg_type(const OperatorParams &op) { return op.ssg & 7; }
void set_ssg_type(OperatorParams &op, int type) { op.ssg |= type & 7; }

} // namespace

EMSCRIPTEN_BINDINGS(ym2612_eg) {
  emscripten::value_object<OperatorParams>("FmOperator")
      .field("attack_rate", &OperatorParams::ar)
      .field("decay_rate", &OperatorParams::dr)
      .field("sustain_rate", &OperatorParams::sr)
      .field("release_rate", &OperatorParams::rr)
      .field("sustain_level", &OperatorParams::sl)
      .field("total_level", &OperatorParams::tl)
      .field("key_scale", &OperatorParams::ks)
      .field("ssg_enable", &ssg_enable, &set_ssg_enable)
      .field("ssg_type_envelope_control", &ssg_type, &set_ssg_type);
  emscripten::value_object<NotePitch>("FmPitch")
      .field("fnum", &NotePitch::fnum)
      .field("block", &NotePitch::block);
  emscripten::value_object<Point>("Point")
      .field("x", &Point::x)
      .field("y", &Point::y);
  emscripten::value_object<PlotArea>("PlotArea")
      .field("min", &PlotArea::min)
      .field("max", &PlotArea::max)
      .field("spanMs", &PlotArea::span_ms);
  emscripten::register_optional<NotePitch>();
  emscripten::class_<EnvelopeSlot>("EnvelopeSlot")
      .constructor()
      .function("set", &EnvelopeSlot::set)
      .function("curve", &EnvelopeSlot::curve)
      .function("cursor", &EnvelopeSlot::cursor)
      .function("heldTrace", &EnvelopeSlot::held_trace)
      .function("releaseTrace", &EnvelopeSlot::release_trace)
      .function("handles", &EnvelopeSlot::handles)
      .function("nearest", &EnvelopeSlot::nearest)
      .function("grab", &EnvelopeSlot::grab)
      .function("drag", &EnvelopeSlot::drag);
  emscripten::function("beginEnvelopeFrame", &begin_frame);
  emscripten::function("voiceExpired", &expired);
  emscripten::function("gridStepMs", &grid_step_ms);
  emscripten::function("handleKeys", &handle_keys);
}
