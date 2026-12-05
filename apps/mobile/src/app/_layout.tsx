import "@/lib/i18n";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { JourneyRunner } from "@/components/journey-runner";
import { Colors, Radii } from "@/constants/theme";
import { startAccountSync } from "@/lib/account";
import { deviceLocale } from "@/lib/i18n";
import { useSettings } from "@/lib/store";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { t, i18n } = useTranslation();
  const locale = useSettings((s) => s.locale);

  useEffect(() => {
    i18n.changeLanguage(locale ?? deviceLocale());
  }, [i18n, locale]);

  useEffect(() => {
    SplashScreen.hideAsync();
    startAccountSync();
  }, []);

  const dark = colorScheme === "dark";
  const colors = Colors[dark ? "dark" : "light"];
  const navTheme = dark ? DarkTheme : DefaultTheme;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Dark clock and icons on light screens, light ones on dark screens. */}
      <StatusBar style={dark ? "light" : "dark"} />
      <QueryClientProvider client={queryClient}>
        <ThemeProvider
          value={{
            ...navTheme,
            colors: {
              ...navTheme.colors,
              primary: colors.tint,
              background: colors.background,
              card: colors.background,
            },
          }}
        >
          {/* Screens draw their own headers (a round back button and a large title, or over the map);
              titles stay set for the system's back menu and screen readers. */}
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
            <Stack.Screen name="index" options={{ title: t("app.name") }} />
            <Stack.Screen name="map" options={{ title: t("home.map") }} />
            <Stack.Screen name="ask" options={{ title: t("ask.title") }} />
            <Stack.Screen name="shared" options={{ title: t("shared.title") }} />
            <Stack.Screen name="plan" options={{ title: t("plan.title") }} />
            {/* Search is a sheet over the screen it was opened from, which stays in view above it. */}
            <Stack.Screen
              name="search"
              options={{
                title: t("common.search"),
                presentation: "transparentModal",
                animation: "fade",
                contentStyle: { backgroundColor: "transparent" },
              }}
            />
            <Stack.Screen name="pick" options={{ title: t("common.chooseOnMap") }} />
            <Stack.Screen name="results" options={{ title: t("results.title") }} />
            <Stack.Screen name="itinerary/[index]" options={{ title: t("results.details") }} />
            <Stack.Screen name="film" options={{ title: t("film.title") }} />
            <Stack.Screen name="walk" options={{ title: t("walk.go"), gestureEnabled: false }} />
            <Stack.Screen name="journey" options={{ title: t("journey.title"), gestureEnabled: false }} />
            <Stack.Screen name="stop/[id]" options={{ title: t("stop.departures") }} />
            <Stack.Screen name="bike/[id]" options={{ title: t("leg.BICYCLE") }} />
            <Stack.Screen
              name="profile"
              options={{
                title: t("profile.open"),
                presentation: "formSheet",
                sheetAllowedDetents: "fitToContents",
                sheetGrabberVisible: true,
                sheetCornerRadius: Radii.sheet,
                contentStyle: { backgroundColor: colors.sheet },
              }}
            />
            <Stack.Screen name="places" options={{ title: t("settings.places") }} />
            <Stack.Screen name="trips" options={{ title: t("profile.trips") }} />
            <Stack.Screen name="settings" options={{ title: t("settings.title") }} />
            <Stack.Screen name="pro" options={{ title: t("pro.title") }} />
            <Stack.Screen name="account" options={{ title: t("account.title") }} />
            <Stack.Screen name="auth" options={{ title: t("account.title"), gestureEnabled: false }} />
          </Stack>
          <JourneyRunner />
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
