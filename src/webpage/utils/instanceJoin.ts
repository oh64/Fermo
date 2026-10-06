import {getBulkUsers, getapiurls, Specialuser} from "./utils.js";

export type InstanceJoin = {
	joinable: Specialuser[];
	urls: {api: string; cdn: string} | undefined;
};

/**
 * Find the stored accounts usable on the given instance
 */
export async function findJoinableAccounts(well: string | null): Promise<InstanceJoin> {
	const users = getBulkUsers();
	const joinable: Specialuser[] = [];
	for (const key in users.users) {
		if (Object.prototype.hasOwnProperty.call(users.users, key)) {
			const user: Specialuser = users.users[key];
			if (well && user.serverurls.wellknown.includes(well)) {
				joinable.push(user);
			}
		}
	}

	let urls: {api: string; cdn: string} | undefined;
	if (!joinable.length && well) {
		const out = await getapiurls(well);
		if (out) {
			urls = out;
			for (const key in users.users) {
				if (Object.prototype.hasOwnProperty.call(users.users, key)) {
					const user: Specialuser = users.users[key];
					if (user.serverurls.api.includes(out.api)) {
						joinable.push(user);
					}
				}
			}
		} else {
			throw new Error("Someone needs to handle the case where the servers don't exist");
		}
	} else {
		urls = joinable[0]?.serverurls;
	}
	return {joinable, urls};
}
