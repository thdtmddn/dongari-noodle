import { describe, expect, it } from "vitest";
import { duration, kitchenTickets, menu, orderProgress, tables, type ActiveOrder } from "../src/lib/pos";
import { createSchema, editSchema, itemTransitions, transitions } from "../src/lib/validation";

const selection = { ramen: "yeol", topping: "none" };
const body = { guestCount: 1, selections: [selection] };

describe("주문 검증", () => {
  it("테이블 8개와 메뉴의 모든 조합을 지원한다", () => {
    expect(tables).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const ramen of menu.ramen) {
      for (const topping of menu.toppings) {
        const selections = Array(12).fill({ ramen: ramen.id, topping: topping.id });
        expect(createSchema.safeParse({ tableNumber: 8, guestCount: 12, selections }).success).toBe(true);
      }
    }
  });
  it.each([0, 9, 1.5, "1", null])("테이블 번호 거부 %s", (tableNumber) => {
    expect(createSchema.safeParse({ ...body, tableNumber }).success).toBe(false);
  });
  it.each([0, 13, 1.5, "2", 2])("잘못된 인원 또는 메뉴 개수 거부 %s", (guestCount) => {
    expect(editSchema.safeParse({ ...body, guestCount }).success).toBe(false);
  });
  it("메뉴가 빠지거나 잘못된 주문을 거부한다", () => {
    for (const person of [{}, { ...selection, ramen: "shin" }, { ...selection, topping: "egg" }]) {
      expect(editSchema.safeParse({ ...body, selections: [person] }).success).toBe(false);
    }
  });
  it("점유 시간과 통계에 시, 분, 초를 구분한다", () => {
    expect(duration(0)).toBe("0초");
    expect(duration(3599, true)).toBe("59:59");
    expect(duration(3601, true)).toBe("1:00:01");
    expect(duration(3680)).toBe("1시간 1분 20초");
  });
});

describe("메뉴별 주방 주문 및 진행률", () => {
  const baseOrder = (overrides: Partial<ActiveOrder>): ActiveOrder => ({
    id: 1,
    tableNumber: 1,
    guestCount: 2,
    selections: [
      { ramen: "yeol", topping: "cheese" },
      { ramen: "yeol", topping: "cheese" },
    ],
    status: "awaiting_cook",
    createdAt: "2026-12-23T01:00:00.000Z",
    updatedAt: "2026-12-23T01:01:00.000Z",
    paidAt: "2026-12-23T01:01:00.000Z",
    sessionId: 1,
    items: [
      {
        id: 101,
        orderId: 1,
        itemIndex: 0,
        ramen: "yeol",
        topping: "cheese",
        status: "awaiting_cook",
        cookingStartedAt: null,
        completedAt: null,
        updatedAt: "2026-12-23T01:01:00.000Z",
      },
      {
        id: 102,
        orderId: 1,
        itemIndex: 1,
        ramen: "yeol",
        topping: "cheese",
        status: "awaiting_cook",
        cookingStartedAt: null,
        completedAt: null,
        updatedAt: "2026-12-23T01:01:00.000Z",
      },
    ],
    ...overrides,
  });

  it("동일 메뉴도 그릇별로 분리하고 결제 시각·주문·순서대로 정렬한다", () => {
    const later = baseOrder({
      id: 1,
      tableNumber: 3,
      paidAt: "2026-12-23T01:05:00.000Z",
      items: [
        {
          id: 202,
          orderId: 1,
          itemIndex: 1,
          ramen: "yeol",
          topping: "cheese",
          status: "awaiting_cook",
          cookingStartedAt: null,
          completedAt: null,
          updatedAt: "2026-12-23T01:05:00.000Z",
        },
        {
          id: 201,
          orderId: 1,
          itemIndex: 0,
          ramen: "yeol",
          topping: "cheese",
          status: "awaiting_cook",
          cookingStartedAt: null,
          completedAt: null,
          updatedAt: "2026-12-23T01:05:00.000Z",
        },
      ],
    });
    const earlier = baseOrder({
      id: 2,
      tableNumber: 1,
      status: "cooking",
      paidAt: "2026-12-23T01:02:00.000Z",
      items: [
        {
          id: 101,
          orderId: 2,
          itemIndex: 0,
          ramen: "sesame",
          topping: "none",
          status: "completed",
          cookingStartedAt: "2026-12-23T01:03:00.000Z",
          completedAt: "2026-12-23T01:04:00.000Z",
          updatedAt: "2026-12-23T01:04:00.000Z",
        },
        {
          id: 102,
          orderId: 2,
          itemIndex: 1,
          ramen: "yeol",
          topping: "rice-cake",
          status: "cooking",
          cookingStartedAt: "2026-12-23T01:03:30.000Z",
          completedAt: null,
          updatedAt: "2026-12-23T01:03:30.000Z",
        },
      ],
    });
    const tickets = kitchenTickets([later, earlier]);
    expect(tickets.map((t) => t.id)).toEqual([102, 201, 202]);
    expect(tickets[0].progress).toEqual({ completed: 1, cooking: 1, total: 2 });
    expect(tickets[1].progress).toEqual({ completed: 0, cooking: 0, total: 2 });
    expect(tickets[2].tableNumber).toBe(3);
  });

  it("테이블별 조리 완료 개수를 상태에 맞게 계산한다", () => {
    expect(orderProgress(baseOrder({ status: "awaiting_cook" }))).toEqual({ completed: 0, cooking: 0, total: 2 });
    expect(orderProgress(baseOrder({ status: "dining", items: [] }))).toEqual({ completed: 2, cooking: 0, total: 2 });
  });

  it("테이블 전이와 메뉴 아이템 전이를 분리한다", () => {
    expect(Object.keys(transitions)).toEqual(["pay", "depart"]);
    expect(Object.keys(itemTransitions)).toEqual(["start", "complete"]);
  });
});
