export type DesktopEnvelope = {
  parent: string;
  verify(containerId: string): Promise<void>;
  close(): Promise<void>;
};
export function openDesktopEnvelope(): Promise<DesktopEnvelope>;
