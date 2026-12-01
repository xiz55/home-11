import { Composition } from "remotion";
import { Promo, PROMO_DURATION, type PromoProps } from "./Promo";

const defaultProps: PromoProps = {
  businessName: "مؤسسة أعمال المنزل",
  tagline: "للصيانة المنزلية",
  services: [
    { title: "صيانة التكييف", icon: "ac" },
    { title: "صيانة الكهرباء", icon: "electric" },
    { title: "السباكة والأدوات الصحية", icon: "plumbing" },
  ],
  cities: ["أبها", "خميس مشيط"],
  hours: "من 8 صباحًا إلى 10 مساءً",
  phone: "0545162361",
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="Promo"
      component={Promo}
      durationInFrames={PROMO_DURATION}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultProps}
    />
  );
};
