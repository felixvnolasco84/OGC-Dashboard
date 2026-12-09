/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  ArgsArrayForOptionalValidator,
  DefaultArgsForOptionalValidator,
  ReturnValueForOptionalValidator,
} from "convex/server";
import type { PropertyValidators, Validator } from "convex/values";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";

type EndpointConfig<
  Ctx,
  ArgsValidator extends PropertyValidators | Validator<any, "required", any> | void,
  ReturnsValidator extends PropertyValidators | Validator<any, "required", any> | void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator>,
  OneOrZeroArgs extends ArgsArrayForOptionalValidator<ArgsValidator>,
> = {
  args?: ArgsValidator;
  returns?: ReturnsValidator;
  handler: (ctx: Ctx, ...args: OneOrZeroArgs) => ReturnValue;
};

export function queryDef<
  ArgsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> = any,
  OneOrZeroArgs extends ArgsArrayForOptionalValidator<ArgsValidator> = DefaultArgsForOptionalValidator<ArgsValidator>,
>(def: EndpointConfig<QueryCtx, ArgsValidator, ReturnsValidator, ReturnValue, OneOrZeroArgs>) {
  return def;
}

export function mutationDef<
  ArgsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> = any,
  OneOrZeroArgs extends ArgsArrayForOptionalValidator<ArgsValidator> = DefaultArgsForOptionalValidator<ArgsValidator>,
>(def: EndpointConfig<MutationCtx, ArgsValidator, ReturnsValidator, ReturnValue, OneOrZeroArgs>) {
  return def;
}

export function actionDef<
  ArgsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnsValidator extends PropertyValidators | Validator<any, "required", any> | void = void,
  ReturnValue extends ReturnValueForOptionalValidator<ReturnsValidator> = any,
  OneOrZeroArgs extends ArgsArrayForOptionalValidator<ArgsValidator> = DefaultArgsForOptionalValidator<ArgsValidator>,
>(def: EndpointConfig<ActionCtx, ArgsValidator, ReturnsValidator, ReturnValue, OneOrZeroArgs>) {
  return def;
}

export function queryHandler<Output>(
  handler: (ctx: QueryCtx) => Promise<Output> | Output,
) {
  return handler;
}

export function mutationHandler<Output>(
  handler: (ctx: MutationCtx) => Promise<Output> | Output,
) {
  return handler;
}

export function actionHandler<Output>(
  handler: (ctx: ActionCtx) => Promise<Output> | Output,
) {
  return handler;
}
