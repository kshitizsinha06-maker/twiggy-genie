export class CommerceError extends Error {
  constructor(public code: string, message: string, public status = 409, public details?: unknown) {
    super(message);
    this.name = "CommerceError";
  }
}
export function fail(code:string,message:string,status=409,details?:unknown):never {
  throw new CommerceError(code,message,status,details);
}
