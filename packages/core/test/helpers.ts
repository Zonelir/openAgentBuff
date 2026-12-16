import type {
  CompletionRequest,
  CompletionResponse,
  ModelProvider,
  ModelSource,
} from '../src';

export class MockProvider implements ModelProvider {
  readonly id: string;
  readonly source: ModelSource;
  readonly calls: CompletionRequest[] = [];
  private readonly responder: (request: CompletionRequest) => CompletionResponse | Promise<CompletionResponse>;
  private readonly available: boolean | (() => boolean);

  constructor(
    id: string,
    source: ModelSource,
    responder: (request: CompletionRequest) => CompletionResponse | Promise<CompletionResponse>,
    available: boolean | (() => boolean) = true,
  ) {
    this.id = id;
    this.source = source;
    this.responder = responder;
    this.available = available;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    this.calls.push(request);
    return this.responder(request);
  }

  isAvailable(): boolean {
    return typeof this.available === 'function' ? this.available() : this.available;
  }
}
