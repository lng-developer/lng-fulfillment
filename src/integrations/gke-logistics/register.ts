import { registerCarrierAdapter } from "@/modules/carrier/registry";
import { createGkeLogisticsAdapter } from "./adapter";

registerCarrierAdapter(createGkeLogisticsAdapter());
