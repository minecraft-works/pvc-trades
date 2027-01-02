Feature: Navigating with the position my game reports
  As a player who shops in the game with the PVC Trades mod
  I want the website to follow where my game says I am, how I travel and what I look at
  So that navigation, the maps and Nearby are exact and immediate, not seconds behind like the map server

  # The game mod reports its player through device sync (`presence`,
  # docs/sync-protocol.md, ADR-045). The map server lists players too, but
  # seconds late, without height detail and without players it hides. While
  # the game reports, its position wins; when the player leaves the server
  # (the mod says so, or the server sees its connection close) the page falls
  # back to the map server at once, and 15 seconds after the last report when
  # the mod just goes silent (map/player-presence.ts). Time runs on
  # Playwright's clock, so "N seconds pass" takes no real time.

  Background:
    Given my player name is "TestPlayer"
    And the app is loaded with shops in overworld and nether, device sync and a controllable clock
    And I have items from multiple shops in my cart
    And the game mod is synced with this browser

  # ============================================================================
  # Where my position comes from
  # ============================================================================

  @game-position @source
  Scenario: Navigation starts at the game's position, not the map server's
    Given the map server shows me in the overworld at (0, 0)
    And the game reports me in the overworld at (100, 200)
    When I start navigation as "TestPlayer"
    Then a player marker should appear on the map at (100, 200)
    And the map server's position should not have been shown

  @game-position @source
  Scenario: A late map server position does not pull me back
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    When the map server shows me in the overworld at (0, 0)
    Then the player marker should stay at (100, 200)

  @game-position @source
  Scenario: Standing still at a shop keeps the game's position
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    And the map server shows me in the overworld at (0, 0)
    When I stand still in the game for 30 seconds
    Then the player marker should stay at (100, 200)

  @game-position @source
  Scenario: Opening navigation while I stand still shows me at once
    Given I stand still in the game in the overworld at (100, 200)
    And the map server does not show me
    When I start navigation as "TestPlayer"
    Then a player marker should appear on the map at (100, 200)

  # The mod's network is gone without a word: the server doesn't notice, so
  # the page waits for the 15 seconds
  @game-position @source
  Scenario: When the game goes silent, the map server takes over
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    And the map server shows me in the overworld at (0, 0)
    When the game mod loses its connection
    And 15 seconds pass
    Then the player marker should move to (0, 0)

  # The mod sends a `presence` that says the player is gone (docs/sync-protocol.md)
  @game-position @source
  Scenario: When I leave the game, the map server takes over at once
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    And the map server shows me in the overworld at (0, 0)
    When I leave the server in the game
    Then the player marker should move to (0, 0)

  # The sync server sees the mod's socket close and says the player is gone
  @game-position @source
  Scenario: When the game closes without saying goodbye, the map server takes over at once
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    And the map server shows me in the overworld at (0, 0)
    When the game closes without saying goodbye
    Then the player marker should move to (0, 0)

  # The sync server out of this browser's reach (the Worker down, the game still in it): the game's
  # positions stop arriving, so after 15 seconds the map server takes over; once the browser is
  # back, the game's position wins again
  @game-position @source @error
  Scenario: When this browser loses the sync server, the map server takes over, and the game again once it is back
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 200)
    And the map server shows me in the overworld at (0, 0)
    When this browser loses its connection to the sync server
    And 15 seconds pass
    Then the player marker should move to (0, 0)
    And the navigation should say my position comes from the map server
    When this browser's connection to the sync server is back
    And the game reports me in the overworld at (100, 200)
    Then the player marker should move to (100, 200)
    And the navigation should say my position comes from the game
  # The Dist column measures from me while Nearby does (ADR-043)
  @game-position @source
  Scenario: The navigation and the Dist column say whether my position comes from the game
    Given I open the app at "?near=me-250"
    And the map server shows me in the overworld at (0, 0)
    And the game reports me in the overworld at (100, 200)
    When I start navigation as "TestPlayer"
    Then the navigation should say my position comes from the game
    And the Dist column measures from "TestPlayer (in game)"
    When the game mod loses its connection
    And 15 seconds pass
    Then the navigation should say my position comes from the map server
    And the Dist column measures from "TestPlayer (live)"

  @game-position @source
  Scenario: The game knows where I am when the map server hides me
    Given the map server does not show me
    And the game reports me in the overworld at (100, 200)
    When I start navigation as "TestPlayer"
    Then a player marker should appear on the map at (100, 200)
    And I should not see "not found" in the distance display

  @game-position @source
  Scenario: The shop map shows me where the game says and the others where the map server says
    Given there is a player "Alice" in the overworld at (150, 250)
    And the map server shows me in the overworld at (0, 0)
    And the game reports me in the overworld at (100, 200)
    When I choose the "Map" tab
    Then the map should show the player "TestPlayer" at (100, 200)
    And the map should show the player "Alice" at (150, 250)

  # Nearby re-runs the search with a new position at most every 5 seconds (ADR-043)
  @game-position @source
  Scenario: Nearby follows the game as I walk
    Given I open the app at "?near=me-250"
    And the game reports me in the overworld at (800, 400)
    And the "Iron Ingot" trade is 0 blocks away
    When the game reports me in the overworld at (900, 400)
    And 5 seconds pass
    Then the "Iron Ingot" trade is 100 blocks away

  # The Map view draws Nearby's circle where I am; I didn't ask for other
  # shops when I walk, so the map stays where it looks (ADR-061 §2)
  @game-position @source @map @nearby
  Scenario: The Map view's Nearby circle follows me as I walk, the map staying where it looks
    Given I open the app at "?near=me-250"
    And the game reports me in the overworld at (800, 400)
    When I choose the "Map" tab
    And I note where the Map view looks and where its Nearby circle is
    And the game reports me in the overworld at (900, 400)
    And 6 seconds pass
    Then the Map view's Nearby circle moved east
    And the Map view looks where I left it
    When I note where the Map view looks and where its Nearby circle is
    And the game reports me in the overworld at (2000, 400)
    And 6 seconds pass
    Then the Map view's Nearby circle moved east
    And the Map view looks where I left it

  # ============================================================================
  # Arriving and the route
  # ============================================================================

  @game-position @arrival
  Scenario: While the game reports, only the game decides when I reached a shop
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    And the next shop is at (100, 200)
    When the map server shows me in the overworld at (100, 197)
    And 6 seconds pass
    Then the shop at (100, 200) is still in my cart
    When the game mod marks the first stop collected
    Then the shop at (100, 200) is bought: off my cart
    And the next shop should become the current target

  # ADR-050: while the mod reports the player's position, only the mod ticks
  # stops off, so the two never disagree about a stop
  @game-position @arrival
  Scenario: Standing at a shop the game reports leaves ticking it off to the game
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 197)
    And the next shop is at (100, 200)
    When 6 seconds pass
    Then the shop at (100, 200) is still in my cart
    When the game mod marks the first stop collected
    Then the shop at (100, 200) is bought: off my cart

  # The web ticks a stop off by hand while the game reports: it is bought,
  # for the game too
  @game-position @arrival @keyboard
  Scenario: Enter on a stop's marker buys it while the game reports where I am
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    And the next shop is at (100, 200)
    When I buy the first stop on the navigation map with the keyboard
    Then the shop at (100, 200) is bought: off my cart

  @game-position @arrival @height
  Scenario: The next stop says how far up or down it is
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 38, 190)
    And the next shop is at (100, 64, 200)
    Then the distance display should show "▲ 26"

  @game-position @route
  Scenario: The route is planned again from where the game says I am
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game reports me in the overworld at (100, 100)
    Then the route should be recalculated from (100, 100)
    And the dotted line should start at (100, 100)

  @game-position @portal
  Scenario: Going through a portal switches the map as soon as the game says so
    Given I am navigating as "TestPlayer" with the game reporting me at (800, 400)
    And the map server shows me in the overworld at (800, 400)
    When the game reports me in the nether at (100, 50)
    Then the view should switch to nether

  # ============================================================================
  # How I travel
  # ============================================================================
  # `presence` says how the player moves (`travel`) and how fast (`speed`)

  @game-position @travel
  Scenario Outline: The player marker shows how I travel
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game reports that I am <travelling>
    Then the player marker should show <how>

    Examples:
      | travelling                  | how                  |
      | walking                     | the walking arrow    |
      | flying with an elytra       | an elytra            |
      | in a boat                   | a boat               |
      | in a minecart               | a minecart           |
      | riding a horse              | a horse              |
      | swimming                    | the swimming arrow   |

  # 600 blocks at 30 blocks a second
  @game-position @travel
  Scenario: The time to the next stop follows how fast I travel
    Given I am navigating as "TestPlayer" with the game reporting me at (100, -400)
    And the next shop is at (100, 200)
    When the game reports that I am flying with an elytra at 30 blocks a second
    Then the distance display should show "about 20 s"

  @game-position @travel
  Scenario: Flying high, the map zooms out to see further ahead
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 64, 0)
    When the game reports me in the overworld at (0, 250, 0)
    Then the navigation map should zoom out

  # ============================================================================
  # Where I look
  # ============================================================================

  @game-position @look
  Scenario: The marker points where I look
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game reports that I look west
    Then it should show an arrow pointing west

  # `presence` says which shop place the player looks at (`look`); the
  # tooltip stays open, so a touch screen sees it without hovering
  @game-position @look
  Scenario: The shop I look at in the game is picked out on the map
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 190)
    When the game reports that I look at the shop at (100, 64, 200)
    Then that shop should be highlighted on the navigation map
    And its tooltip should list that shop's trades

  # On a phone nothing hovers: the look tooltip stays open by itself, and a tap on the map beside it leaves it
  @game-position @look @touch
  Scenario: On a phone the shop I look at in the game shows its trades without a touch, whole on the screen
    Given the screen is a phone's, 390 pixels wide
    And I am navigating as "TestPlayer" with the game reporting me at (100, 190)
    When the game reports that I look at the shop at (100, 64, 200)
    Then that shop should be highlighted on the navigation map
    And its tooltip should list that shop's trades
    And its tooltip should be whole on the screen
    When I tap the navigation map away from the shop
    Then its tooltip should list that shop's trades
  @game-position @look
  Scenario: Looking away clears the highlight
    Given I am navigating as "TestPlayer" with the game reporting me at (100, 190)
    And the game reports that I look at the shop at (100, 64, 200)
    When the game reports that I look at no shop
    Then no shop should be highlighted on the navigation map

  # ============================================================================
  # Fresh and smooth
  # ============================================================================
  # While moving, the game sends its position up to 4 times a second, each
  # passed on at once (the sync server coalesces faster ones so the latest
  # still arrives). It sends only when
  # something changed (moved half a block, turned, changed world), but always
  # the whole state, never a difference: the server keeps no presence, so a
  # page that opens later learns everything from the next one. Standing
  # still, it checks in every 5 seconds, and at once when a page starts
  # watching.

  @game-position @rate
  Scenario: Every position the game sends reaches the map at once, in order
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game reports me at (4, 0), (8, 0), (12, 0) and (16, 0) within one second
    Then the player marker should pass through each of them in order
    And the player marker should move to (16, 0)

  @game-position @rate
  Scenario: A fast burst of positions still lands on the last one
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game sends a fast burst of positions (4, 0), (8, 0) and (16, 0)
    Then the player marker should move to (16, 0)

  @game-position @rate
  Scenario: A fast burst of positions still lands on the last one on the Map view
    Given the map server shows me in the overworld at (0, 0)
    And the game reports me in the overworld at (0, 0)
    When I choose the "Map" tab
    And the game sends a fast burst of positions (40, 0), (80, 0) and (120, 0)
    Then the map should show the player "TestPlayer" at (120, 0)

  @game-position @rate
  Scenario: An older game that reports once a second still moves the marker
    Given I am navigating as "TestPlayer" with the game reporting me at (0, 0)
    When the game reports me in the overworld at (50, 0)
    Then the player marker should move to (50, 0)
