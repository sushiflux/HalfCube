// The one message line under the fields of a panel. Its room (two lines) is reserved whether or not it says anything, so a message that comes or goes moves
// nothing; a longer text scrolls inside the line instead of being cut. The text is selectable, announced politely, and marked by the error colour only
// together with its words (the field above carries aria-invalid).
import { cx } from "../cx.ts";
import { ScrollArea } from "../ScrollArea.tsx";

export interface ReservedMessageProps {
  /** The id the fields name with aria-describedby. */
  id: string;
  /** The words; empty: the line is quiet (and keeps its room). */
  text: string;
  testId?: string;
  className?: string;
}

export function ReservedMessage({ id, text, testId, className }: ReservedMessageProps) {
  return (
    <div id={id} role="status" aria-live="polite" data-testid={testId} className={cx("h-9 text-[12px] leading-[1.45]", className)}>
      <ScrollArea className="h-full" viewportClassName="select-text">
        <span className={cx(text !== "" && "text-error")}>{text}</span>
      </ScrollArea>
    </div>
  );
}
