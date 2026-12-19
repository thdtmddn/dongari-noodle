import { describe, expect, it } from "vitest";
import { duration, menu, tables } from "../src/lib/pos";
import { createSchema, editSchema } from "../src/lib/validation";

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
