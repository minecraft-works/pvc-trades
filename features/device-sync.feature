Feature: Sync my data between my devices and the game mod
  As a player who plans on a laptop and shops with a phone or in the game
  I want my cart, route, stops collected, watchlist, hidden shops, preferences (player name, flip alert) and bookmarks the same on every device
  So that I can plan on one and shop with another

  @sync
  Scenario: Turning sync on and adding a second device with a code
    Given the app is open on my laptop with sync available
    And I add a trade to the cart on my laptop
    When I turn on sync on my laptop
    And I make a pairing code on my laptop
    And I join with that code on my phone
    Then my phone's cart badge should show 1
    And my laptop should list 2 devices

  @sync
  Scenario: A change on one device shows on the other while both are open
    Given my laptop and my phone are synced
    When I add a trade to the cart on my laptop
    Then my phone's cart badge should show 1
    When I watch "Diamond" on my phone
    Then my laptop's watchlist should hold "diamond"

  @sync
  Scenario: Joining asks before replacing what this browser holds
    Given sync is on on my laptop
    And I add a trade to the cart on my phone
    When I make a pairing code on my laptop
    And I enter that code on my phone
    Then my phone should ask before replacing "the cart (1)"
    When I confirm joining on my phone
    Then my phone should be synced
    And my phone's cart should be empty

  @sync
  Scenario: A wrong code is refused
    Given sync is on on my laptop
    When I enter the code "AAAA-AAAA" on my phone
    Then my phone should say the code is wrong

  # The code field is a form: Enter joins, as the Join button does; the dialog keeps the focus as it turns to the synced view
  @sync @keyboard
  Scenario: Joining with the keyboard alone: Sync opened with Enter, the code typed, Enter to join
    Given sync is on on my laptop
    And I add a trade to the cart on my laptop
    And I make a pairing code on my laptop
    When I open Sync on my phone with the keyboard
    And I tab to the pairing code field on my phone, type that code and press Enter
    Then my phone should be synced
    And my phone's cart badge should show 1
    And the focus should still be in Sync on my phone

  @sync
  Scenario: A pairing link joins without typing the code
    Given sync is on on my laptop
    When I make a pairing code on my laptop
    And I open the pairing link on my phone
    Then my phone should be synced
    And the address on my phone should have no pairing code

  @sync
  Scenario: A removed device stops syncing
    Given my laptop and my phone are synced
    When I remove the other device on my laptop
    Then my phone should show the message "this device was removed"

  # ADR-068: the code ends on the device's own clock, and nothing is asked for until New code
  @sync
  Scenario: A pairing code that expired says so, and New code makes another with the keyboard
    Given time runs on a controllable clock
    And sync is on on my laptop
    When I show a pairing code in Sync on my laptop
    And 300 seconds pass
    Then my laptop should say the code expired, with no new code asked for
    When I make a new code with the keyboard in Sync on my laptop
    Then my laptop should show a new pairing code

  # ADR-068: the server tells the account's devices; the code a device joined with is used up
  @sync @touch
  Scenario: A device that joins while Sync is open is listed, and the code it used closes
    Given sync is on on my laptop
    When I tap "Add a device" in Sync on my laptop, a full touch target
    And the game mod joins with the code shown on my laptop
    Then my laptop should list 2 devices
    And my laptop should say "PVC Trades mod" was added with the code

  @sync
  Scenario: A device removed on another device leaves the list of an open Sync
    Given my laptop and my phone are synced
    And the game mod joins with a code from my laptop
    When I open Sync on my phone
    Then my phone should list 3 devices
    When I remove the game mod on my laptop
    Then my phone should list 2 devices

  @sync
  Scenario: The game mod sees the route, and a stop it ticks off is bought: off every cart
    Given sync is on on my laptop
    And I add a trade to the cart on my laptop
    And I make a pairing code on my laptop
    And I join with that code on my phone
    When the game mod joins with a code from my laptop
    Then the game mod should see 1 stop on the route
    When the game mod marks the first stop collected
    Then the stop is bought: off the cart on my laptop and in the game

  @sync @route
  Scenario: The game mod and the site share the route's mode
    Given sync is on on my laptop
    And I add a trade to the cart on my laptop
    When the game mod joins with a code from my laptop
    Then the game mod should see a dynamic route
    When I choose the static route on my laptop
    Then the game mod should see a static route
    When the game mod switches the route to dynamic
    Then my laptop's route should be dynamic

  @sync
  Scenario: Nearby measures from where the game mod says I am
    Given my player name is "TestPlayer"
    And the live stream sends only other players
    And the app is open on my laptop with sync available at "?near=me-250"
    And I turn on sync on my laptop
    When the game mod joins with a code from my laptop
    And the game mod reports "TestPlayer" in the overworld at (800, 400)
    Then the Nearby pill reads "within 250 of me"
    And the "Iron Ingot" trade is 0 blocks away

  @sync @route
  Scenario: The route's mode follows from one device to the other
    Given my laptop and my phone are synced
    And I add a trade to the cart on my laptop
    When I choose the static route on my laptop
    Then my phone's route should be static
    When I choose the dynamic route on my phone
    Then my laptop's route should be dynamic

  # ADR-042: hidden shops are a personal view, shared only between the player's own devices
  @sync @hide
  Scenario: A shop hidden on one device leaves the other's results, and shown again comes back
    Given my laptop and my phone are synced
    And my phone should list 7 trades, 2 of them in the "Enchanted Items Shop"
    When I hide the shop of the "Diamond Sword" trade on my laptop
    Then my phone should list 5 trades, 0 of them in the "Enchanted Items Shop"
    When I show "Enchanted Items Shop by EnchantOwner" again from the Buying menu on my phone
    Then my laptop should list 7 trades, 2 of them in the "Enchanted Items Shop"

  @sync @prefs
  Scenario: The player name follows from one device to the other, and a cleared one is cleared on both
    Given my laptop and my phone are synced
    When I type "TestPlayer" as my player name on my laptop
    Then my phone's player name should be "TestPlayer"
    When I clear my player name on my phone
    Then my laptop should have no player name

  @sync @prefs @flip-alerts
  Scenario: The flip alert turned on on one device is on on the other, and turned off on both
    Given my laptop and my phone are synced
    When I turn on the flip alert on my laptop
    Then the flip alert should be on on my phone
    When I turn off the flip alert on my phone
    Then the flip alert should be off on my laptop

  @sync @route
  Scenario: A static order the game mod sets is the website's order too
    Given sync is on on my laptop
    And I add a trade to the cart on my laptop
    And I add the "Iron Ingot" trade to the cart on my laptop
    And the game mod joins with a code from my laptop
    And my laptop's route should visit "Emerald" first
    When the game mod reverses the route and makes it static
    Then my laptop's route should be static
    And my laptop's route should visit "Iron ingot" first

  # ============================================================================
  # When things go wrong
  # ============================================================================

  @sync @robustness @error
  Scenario: A device that lost its connection catches up when it is back
    Given my laptop and my phone are synced
    When my phone loses its connection
    Then my phone should say it is offline
    When I add a trade to the cart on my laptop
    And I watch "Diamond" on my phone
    And my phone's connection is back
    Then my phone's cart badge should show 1
    And my laptop's watchlist should hold "diamond"
    And my phone should be synced

  @sync @robustness @error @hide
  Scenario: A shop hidden and one shown again while a device was offline follow when it is back
    Given my laptop and my phone are synced
    And I hide the shop of the "Diamond Sword" trade on my laptop
    And my phone should list 5 trades, 0 of them in the "Enchanted Items Shop"
    When my phone loses its connection
    And I show "Enchanted Items Shop by EnchantOwner" again from the Buying menu on my laptop
    And I hide the shop of the "Blaze Rod" trade on my laptop
    And my phone's connection is back
    Then my phone should list 6 trades, 2 of them in the "Enchanted Items Shop"
    And my phone should list 6 trades, 0 of them in the "Nether Coords Shop"
    And my phone should be synced

  @sync @robustness @error @prefs
  Scenario: Preferences changed and reset while a device was offline follow when it is back
    Given my laptop and my phone are synced
    And I type "TestPlayer" as my player name on my laptop
    And my phone's player name should be "TestPlayer"
    When my phone loses its connection
    And I clear my player name on my laptop
    And I turn on the flip alert on my laptop
    And my phone's connection is back
    Then my phone should have no player name
    And the flip alert should be on on my phone
    And my phone should be synced

  @sync @robustness @error
  Scenario: A browser that goes offline says so at once, though its socket never closed
    Given my laptop and my phone are synced
    When my phone's browser goes offline without a word from its socket
    Then my phone should say it is offline
    When my phone's connection is back
    Then my phone should be synced

  @sync @robustness
  Scenario: A device removed while it was closed is told when it opens
    Given my laptop and my phone are synced
    When I close the app on my phone
    And I remove the other device on my laptop
    And I open the app on my phone again
    Then my phone should show the message "this device was removed"
    And sync should be off on my phone

  @sync @robustness @error
  Scenario: The devices that can't be listed say so, and Try again lists them
    Given sync is on on my laptop
    And the sync server can't list the devices
    When I open Sync on my laptop
    Then my laptop should say it couldn't list the devices
    When the sync server can list the devices again
    And I press Try again under the devices on my laptop
    Then my laptop should list 1 devices

  @sync @robustness
  Scenario: Sync turned on anew shows nothing of the account this browser left
    Given sync is on on my laptop
    And the sync server can't list the devices
    When I open Sync on my laptop
    And I press "Add a device" in Sync on my laptop
    And I press "Stop syncing here" in Sync on my laptop
    And the sync server can list the devices again
    And I press "Turn on sync" in Sync on my laptop
    Then my laptop should list 1 devices
    And my laptop should show no pairing code

  # docs/sync-protocol.md: clients ignore fields and message types they don't know
  @sync @robustness
  Scenario: What a newer server sends that this version does not know is ignored
    Given my laptop and my phone are synced
    When the sync server sends my phone a message of a type it does not know
    And the sync server adds fields my phone does not know to its messages
    And I add a trade to the cart on my laptop
    Then my phone's cart badge should show 1
    And my phone should be synced

  # docs/sync-protocol.md: a client skips the entries of a collection it doesn't know, and reads the rest
  @sync @robustness
  Scenario: Entries of a collection a newer server added are skipped, and the rest of the message counts
    Given my laptop and my phone are synced
    When the sync server sends my phone a watched "beacon" with an entry of a collection it does not know
    Then my phone's watchlist should hold "beacon"
    And my phone should be synced
