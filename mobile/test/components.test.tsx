import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import type { Message } from "../src/chat";
import { Composer } from "../src/components/Composer";
import { MessageBubble } from "../src/components/MessageBubble";

const reply = (over: Partial<Message> = {}): Message => ({
  id: "a1",
  role: "assistant",
  text: "The answer is **42**.",
  tools: [],
  status: "done",
  ...over,
});

describe("MessageBubble", () => {
  it("renders assistant Markdown and the token usage", async () => {
    await render(<MessageBubble message={reply({ usage: { input: 120, output: 8 } })} />);
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText("120 in · 8 out tokens")).toBeTruthy();
  });

  it("shows tool activity and expands it on tap", async () => {
    const message = reply({
      tools: [{ id: "t1", name: "calculator", input: { expression: "6*7" }, status: "ok", output: { result: 42 }, ms: 3 }],
    });
    await render(<MessageBubble message={message} />);
    expect(screen.getByText("Calculator")).toBeTruthy();
    expect(screen.queryByText("input")).toBeNull();
    await fireEvent.press(screen.getByText("Calculator"));
    expect(screen.getByText("input")).toBeTruthy();
  });

  it("shows errors and copies the text on long press", async () => {
    await render(<MessageBubble message={reply({ status: "error", error: "Server responded 500" })} />);
    expect(screen.getByText("⚠ Server responded 500")).toBeTruthy();
    await fireEvent(screen.getByAccessibilityHint("Long press to copy"), "longPress");
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("The answer is **42**.");
  });
});

describe("Composer", () => {
  it("sends trimmed text and clears the input", async () => {
    const onSend = jest.fn();
    await render(<Composer busy={false} onSend={onSend} onStop={jest.fn()} />);
    const input = screen.getByPlaceholderText("Ask anything…");
    await fireEvent.changeText(input, "hello");
    await fireEvent.press(screen.getByLabelText("Send"));
    expect(onSend).toHaveBeenCalledWith("hello");
    expect(input.props.value).toBe("");
  });

  it("turns into a stop button while busy", async () => {
    const onStop = jest.fn();
    await render(<Composer busy onSend={jest.fn()} onStop={onStop} />);
    await fireEvent.press(screen.getByLabelText("Stop"));
    expect(onStop).toHaveBeenCalled();
  });
});

describe("accessibility", () => {
  it("describes tool chips with their status and expanded state", async () => {
    const message = reply({ tools: [{ id: "t1", name: "get_weather", input: {}, status: "running" }] });
    await render(<MessageBubble message={message} />);
    const chip = screen.getByLabelText("Weather tool, running");
    expect(chip.props.accessibilityState).toMatchObject({ expanded: false, busy: true });
  });

  it("labels the composer and disables send when empty", async () => {
    await render(<Composer busy={false} onSend={jest.fn()} onStop={jest.fn()} />);
    expect(screen.getByLabelText("Message")).toBeTruthy();
    expect(screen.getByLabelText("Send").props.accessibilityState).toMatchObject({ disabled: true });
  });
});
