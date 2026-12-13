import { registerPlugin } from "@capacitor/core";

window.LiveVozHost = window.Capacitor?.isNativePlatform?.()
	? registerPlugin("LiveVozHost")
	: null;