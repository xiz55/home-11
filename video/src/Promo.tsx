import {
  AbsoluteFill,
  Easing,
  interpolate,
  Series,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont } from "@remotion/google-fonts/Cairo";

const { fontFamily } = loadFont("normal", {
  weights: ["400", "700", "900"],
  subsets: ["arabic", "latin"],
});

type ServiceIcon = "ac" | "electric" | "plumbing";

export type PromoProps = {
  businessName: string;
  tagline: string;
  services: { title: string; icon: ServiceIcon }[];
  cities: string[];
  hours: string;
  phone: string;
};

const COLORS = {
  bg: "#0b2239",
  bgAccent: "#12385c",
  text: "#f8fafc",
  muted: "#a9bdd3",
  accent: "#f5a524",
  card: "rgba(255,255,255,0.07)",
  cardBorder: "rgba(255,255,255,0.14)",
};

// مدة كل مشهد بالإطارات (30 إطارًا = ثانية واحدة)
const SCENES = { intro: 70, services: 100, coverage: 60, cta: 70 };
export const PROMO_DURATION =
  SCENES.intro + SCENES.services + SCENES.coverage + SCENES.cta;

const FADE = 10;

/** يظهر المحتوى تدريجيًا في بداية المشهد ويختفي في نهايته */
const SceneFade: React.FC<{
  children: React.ReactNode;
  duration: number;
  fadeOut?: boolean;
}> = ({ children, duration, fadeOut = true }) => {
  const frame = useCurrentFrame();
  const fadeIn = interpolate(frame, [0, FADE], [0, 1], {
    extrapolateRight: "clamp",
  });
  const out = fadeOut
    ? interpolate(frame, [duration - FADE, duration], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;
  return (
    <AbsoluteFill style={{ opacity: Math.min(fadeIn, out) }}>
      {children}
    </AbsoluteFill>
  );
};

const Background: React.FC = () => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 40) * 60;
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bg, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          width: 1200,
          height: 1200,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${COLORS.bgAccent} 0%, transparent 70%)`,
          top: -300 + drift,
          right: -400,
        }}
      />
      <div
        style={{
          position: "absolute",
          width: 900,
          height: 900,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(245,165,36,0.18) 0%, transparent 70%)",
          bottom: -250 - drift,
          left: -300,
        }}
      />
    </AbsoluteFill>
  );
};

const Icon: React.FC<{ type: ServiceIcon; size: number }> = ({ type, size }) => {
  const stroke = COLORS.accent;
  if (type === "electric") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path d="M13 2 4 14h7l-1 8 9-12h-7z" fill={stroke} />
      </svg>
    );
  }
  if (type === "plumbing") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <path
          d="M12 2.5C9 7 6 10.2 6 14a6 6 0 0 0 12 0c0-3.8-3-7-6-11.5z"
          fill={stroke}
        />
      </svg>
    );
  }
  // ac: ندفة ثلج
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={2.2}
      strokeLinecap="round"
    >
      {[0, 60, 120].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 12 12)`}>
          <line x1="12" y1="2" x2="12" y2="22" />
          <polyline points="9,4.5 12,7 15,4.5" />
          <polyline points="9,19.5 12,17 15,19.5" />
        </g>
      ))}
    </svg>
  );
};

const Intro: React.FC<Pick<PromoProps, "businessName" | "tagline">> = ({
  businessName,
  tagline,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const titleIn = spring({ frame, fps, config: { damping: 14 } });
  const taglineIn = spring({ frame: frame - 12, fps, config: { damping: 200 } });
  const lineWidth = interpolate(frame, [18, 45], [0, 420], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", gap: 40 }}
    >
      <div
        style={{
          fontSize: 120,
          fontWeight: 900,
          color: COLORS.text,
          textAlign: "center",
          lineHeight: 1.2,
          transform: `scale(${interpolate(titleIn, [0, 1], [0.7, 1])})`,
          opacity: titleIn,
          padding: "0 60px",
        }}
      >
        {businessName}
      </div>
      <div
        style={{
          height: 10,
          width: lineWidth,
          borderRadius: 5,
          backgroundColor: COLORS.accent,
        }}
      />
      <div
        style={{
          fontSize: 72,
          fontWeight: 700,
          color: COLORS.accent,
          opacity: taglineIn,
          transform: `translateY(${interpolate(taglineIn, [0, 1], [40, 0])}px)`,
        }}
      >
        {tagline}
      </div>
    </AbsoluteFill>
  );
};

const Services: React.FC<Pick<PromoProps, "services">> = ({ services }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const headingIn = spring({ frame, fps, config: { damping: 200 } });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        padding: "0 70px",
        gap: 48,
      }}
    >
      <div
        style={{
          fontSize: 88,
          fontWeight: 900,
          color: COLORS.text,
          opacity: headingIn,
          marginBottom: 20,
        }}
      >
        خدماتنا
      </div>
      {services.map((service, i) => {
        const progress = spring({
          frame: frame - 10 - i * 12,
          fps,
          config: { damping: 15 },
        });
        return (
          <div
            key={service.title}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 36,
              padding: "40px 44px",
              borderRadius: 36,
              backgroundColor: COLORS.card,
              border: `2px solid ${COLORS.cardBorder}`,
              opacity: progress,
              // ندخل من اليمين لأن اتجاه القراءة RTL
              transform: `translateX(${interpolate(progress, [0, 1], [220, 0])}px)`,
            }}
          >
            <div
              style={{
                width: 124,
                height: 124,
                borderRadius: 32,
                backgroundColor: "rgba(245,165,36,0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Icon type={service.icon} size={76} />
            </div>
            <div style={{ fontSize: 56, fontWeight: 700, color: COLORS.text, whiteSpace: "nowrap" }}>
              {service.title}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Coverage: React.FC<Pick<PromoProps, "cities" | "hours">> = ({
  cities,
  hours,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const hoursIn = spring({ frame: frame - 20, fps, config: { damping: 200 } });

  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", gap: 70 }}
    >
      <div style={{ fontSize: 64, fontWeight: 700, color: COLORS.muted }}>
        نخدمكم في
      </div>
      <div style={{ display: "flex", gap: 36 }}>
        {cities.map((city, i) => {
          const p = spring({ frame: frame - i * 8, fps, config: { damping: 12 } });
          return (
            <div
              key={city}
              style={{
                fontSize: 80,
                fontWeight: 900,
                color: COLORS.bg,
                backgroundColor: COLORS.accent,
                padding: "18px 56px",
                borderRadius: 999,
                transform: `scale(${p})`,
              }}
            >
              {city}
            </div>
          );
        })}
      </div>
      <div
        style={{
          fontSize: 56,
          fontWeight: 700,
          color: COLORS.text,
          opacity: hoursIn,
          textAlign: "center",
          lineHeight: 1.6,
        }}
      >
        أوقات الدوام
        <br />
        <span style={{ color: COLORS.accent }}>{hours}</span>
      </div>
    </AbsoluteFill>
  );
};

const CallToAction: React.FC<Pick<PromoProps, "phone">> = ({ phone }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 12 } });
  const pulse = 1 + Math.sin(frame / 5) * 0.03;

  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", gap: 60 }}
    >
      <div
        style={{
          fontSize: 110,
          fontWeight: 900,
          color: COLORS.text,
          transform: `scale(${enter})`,
        }}
      >
        اتصل الآن
      </div>
      <div
        style={{
          fontSize: 104,
          fontWeight: 900,
          color: COLORS.bg,
          backgroundColor: COLORS.accent,
          padding: "26px 70px",
          borderRadius: 40,
          direction: "ltr",
          letterSpacing: 4,
          opacity: enter,
          transform: `scale(${pulse * enter})`,
        }}
      >
        {phone}
      </div>
    </AbsoluteFill>
  );
};

export const Promo: React.FC<PromoProps> = (props) => {
  return (
    <AbsoluteFill style={{ fontFamily, direction: "rtl" }}>
      <Background />
      <Series>
        <Series.Sequence durationInFrames={SCENES.intro}>
          <SceneFade duration={SCENES.intro}>
            <Intro businessName={props.businessName} tagline={props.tagline} />
          </SceneFade>
        </Series.Sequence>
        <Series.Sequence durationInFrames={SCENES.services}>
          <SceneFade duration={SCENES.services}>
            <Services services={props.services} />
          </SceneFade>
        </Series.Sequence>
        <Series.Sequence durationInFrames={SCENES.coverage}>
          <SceneFade duration={SCENES.coverage}>
            <Coverage cities={props.cities} hours={props.hours} />
          </SceneFade>
        </Series.Sequence>
        <Series.Sequence durationInFrames={SCENES.cta}>
          <SceneFade duration={SCENES.cta} fadeOut={false}>
            <CallToAction phone={props.phone} />
          </SceneFade>
        </Series.Sequence>
      </Series>
    </AbsoluteFill>
  );
};
