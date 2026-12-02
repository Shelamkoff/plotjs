export interface Theme {
  readonly background: string;
  readonly foreground: string;
  readonly grid: string;
  readonly axis: string;
  readonly font: string;
  readonly palette: readonly string[];
  readonly lineWidth: number;
  readonly pointRadius: number;
  readonly gridWidth: number;
  readonly axisWidth: number;
  readonly tickGap: number;
  readonly barWidth: number;
  readonly barGap: number;
}
export interface SeriesStyle {
  readonly stroke?: string;
  readonly fill?: string;
  readonly lineWidth?: number;
  readonly radius?: number;
  readonly barWidth?: number;
}
export interface ResolvedStyle {
  readonly stroke: string;
  readonly fill: string;
  readonly lineWidth: number;
  readonly radius: number;
  readonly barWidth: number;
}
export const lightTheme: Theme = Object.freeze({background:'#ffffff', foreground:'#28313b', grid:'#e3e7ec', axis:'#a3acb7', font:'12px system-ui, sans-serif', palette:Object.freeze(['#2864b6','#087f70','#c66c25','#8555a8']), lineWidth:2,pointRadius:3,gridWidth:1,axisWidth:1,tickGap:6,barWidth:12,barGap:4});
export const darkTheme: Theme = Object.freeze({background:'#15191f', foreground:'#e3e8ed', grid:'#303841', axis:'#687482', font:'12px system-ui, sans-serif', palette:Object.freeze(['#80aaf2','#62d0b6','#f1a05b','#bc9ee3']), lineWidth:2,pointRadius:3,gridWidth:1,axisWidth:1,tickGap:6,barWidth:12,barGap:4});
export function nonempty(value: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError('Expected a nonempty string');
  return value;
}
export function positive(value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Expected a finite positive number');
  return value;
}
function nonnegative(value:number):number {
  if(!Number.isFinite(value)||value<0)throw new RangeError('Expected a finite nonnegative number');
  return value;
}
export function resolveTheme(input: Partial<Theme> = {}): Theme {
  const palette = input.palette ?? lightTheme.palette;
  if (!Array.isArray(palette) || palette.length === 0) throw new TypeError('Palette must not be empty');
  return Object.freeze({background:nonempty(input.background ?? lightTheme.background),foreground:nonempty(input.foreground ?? lightTheme.foreground),grid:nonempty(input.grid ?? lightTheme.grid),axis:nonempty(input.axis ?? lightTheme.axis),font:nonempty(input.font ?? lightTheme.font),palette:Object.freeze(Array.from(palette,nonempty)),lineWidth:positive(input.lineWidth ?? lightTheme.lineWidth),pointRadius:positive(input.pointRadius ?? lightTheme.pointRadius),gridWidth:nonnegative(input.gridWidth??lightTheme.gridWidth),axisWidth:nonnegative(input.axisWidth??lightTheme.axisWidth),tickGap:nonnegative(input.tickGap??lightTheme.tickGap),barWidth:positive(input.barWidth??lightTheme.barWidth),barGap:nonnegative(input.barGap??lightTheme.barGap)});
}
export function resolveStyle(theme: Theme, index: number, input: SeriesStyle = {}): ResolvedStyle {
  const color = theme.palette[index % theme.palette.length]!;
  return Object.freeze({stroke:nonempty(input.stroke ?? color),fill:nonempty(input.fill ?? color),lineWidth:positive(input.lineWidth ?? theme.lineWidth),radius:positive(input.radius ?? theme.pointRadius),barWidth:positive(input.barWidth ?? theme.barWidth)});
}
