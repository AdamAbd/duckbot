// @vitest-environment jsdom
import { sharedPartsSuite, type SharedParts } from "../../test/shared-parts";
import * as ui from "../../index";

sharedPartsSuite("web", ui as unknown as SharedParts);
