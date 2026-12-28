// @vitest-environment jsdom
import { limitMeterSuite } from "../../test/limit-meter";
import { LimitMeter } from "./limit-meter.web";

limitMeterSuite("web", LimitMeter);
