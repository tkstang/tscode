import { replyPreview as preview } from "@tscode/shared/mobile-spaces/captainReport";
import { markdownPlainText } from "../../chat/timelineMinimapItems";
export {
  CAPTAIN_TITLE,
  captainName,
  resolveCaptains,
  type Captains,
} from "@tscode/shared/mobile-spaces/captains.logic";

export const replyPreview = (markdown: string) => preview(markdown, markdownPlainText);
