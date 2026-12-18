// The address of Ko-fi's symbol in this build, or undefined while the file is not there.
const files = import.meta.glob<string>("./symbol/ko-fi.{svg,png}", { eager: true, query: "?url", import: "default" });

export const supportSymbol: string | undefined = files["./symbol/ko-fi.svg"] ?? files["./symbol/ko-fi.png"];
