import {beforeEach, describe, expect, it} from "vitest";
import {
	getUserInfos,
	setUserInfos,
	updateUserInfos,
} from "../src/webpage/utils/storage/userInfos.js";

const KEY = "userinfos";

describe("userInfos", () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it("falls back on an empty blob when nothing is stored", () => {
		expect(getUserInfos()).toEqual({currentuser: null, users: {}});
	});

	it("falls back on an empty blob when the stored value is corrupt", () => {
		localStorage.setItem(KEY, "{not json");
		expect(getUserInfos()).toEqual({currentuser: null, users: {}});
	});

	it.each(["null", "[]", '"a string"', "42"])(
		"falls back on an empty blob for a non-object value (%s)",
		(value) => {
			localStorage.setItem(KEY, value);
			expect(getUserInfos()).toEqual({currentuser: null, users: {}});
		},
	);

	it("repairs a blob without a users map", () => {
		localStorage.setItem(KEY, JSON.stringify({currentuser: "someone"}));
		expect(getUserInfos().users).toEqual({});
	});

	it("repairs a blob without a currentuser", () => {
		localStorage.setItem(KEY, JSON.stringify({users: {a: {}}}));
		expect(getUserInfos().currentuser).toBeNull();
	});

	it("round-trips users", () => {
		setUserInfos({currentuser: "uid1", users: {uid1: {email: "a@example.com"}}});
		const info = getUserInfos();
		expect(info.currentuser).toBe("uid1");
		expect(info.users.uid1.email).toBe("a@example.com");
	});

	it("read-modify-writes in one step", () => {
		setUserInfos({currentuser: "uid1", users: {uid1: {}}});
		updateUserInfos((info) => {
			info.users.uid2 = {email: "b@example.com"};
		});
		const info = getUserInfos();
		expect(Object.keys(info.users)).toEqual(["uid1", "uid2"]);
		expect(info.currentuser).toBe("uid1");
	});

	it("starts from a valid blob even when storage is corrupt", () => {
		localStorage.setItem(KEY, "}}}");
		updateUserInfos((info) => {
			info.users.uid1 = {};
		});
		expect(getUserInfos().users.uid1).toEqual({});
	});

	it("keeps arbitrary extra fields", () => {
		setUserInfos({currentuser: null, users: {}, accent_color: "#ff0000"});
		expect(getUserInfos().accent_color).toBe("#ff0000");
	});
});
