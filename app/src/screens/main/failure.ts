// What a failed user action tells the window's error dialog (screens/main/report.tsx shows it).

export interface Failure {
  /** What failed, specific. */
  title: string;
  code: string;
  /** Sentences that explain what it means for the user. */
  text?: string;
  /** The error the failure came from; its text goes under the technical details. */
  error?: unknown;
}
