import {readStorageJson, writeStorageJson} from "./json.js";

const USER_INFOS_KEY = "userinfos";

export type UserInfos = {
	currentuser: string | null;
	users: {[uid: string]: any};
	preferences?: {
		theme?: string;
		notifications?: boolean;
		notisound?: string;
		volume?: number;
	};
	instances?: {[wellknown: string]: any};
	accent_color?: string;
	[key: string]: any;
};

function emptyUserInfos(): UserInfos {
	return {currentuser: null, users: {}};
}

export function getUserInfos(): UserInfos {
	const info = readStorageJson<UserInfos | null>(USER_INFOS_KEY, null);
	if (!info || typeof info !== "object" || Array.isArray(info)) {
		return emptyUserInfos();
	}
	if (!info.users || typeof info.users !== "object") {
		info.users = {};
	}
	if (info.currentuser === undefined) {
		info.currentuser = null;
	}
	return info;
}

export function setUserInfos(info: UserInfos): void {
	writeStorageJson(USER_INFOS_KEY, info);
}

export function updateUserInfos(update: (info: UserInfos) => void): UserInfos {
	const info = getUserInfos();
	update(info);
	setUserInfos(info);
	return info;
}
