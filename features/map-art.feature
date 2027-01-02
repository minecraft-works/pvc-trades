Feature: Map art pictures
  As a player buying map art
  I want to see what a map looks like, where it hangs and who sells it
  So that I can pick map art by its looks, not only its name

  Pictures come from players with the PVC Trades game mod, who saw the maps
  in the game (ADR-049); the history Worker serves them.

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: A map's picture icon opens its picture large, in the game's colours
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    When I open the picture of "Sunset" from its row
    Then the viewer shows "Sunset"
    And the picture is drawn in the game's colours

  @map-art
  Scenario: A bundle's picture icon goes through its maps
    Given a player sent the first and last of the 3 maps of the bundle "Garden"
    And the app is open
    When I open the picture of "Garden" from its row
    Then the viewer goes through 2 pictures

  # The viewer's history entry opens it again on a reload (ADR-063); without the map art it can't: it says so and is left
  @map-art @error
  Scenario: A picture open as the page reloads while the map art can't be had is told and closed, the trades staying
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    When I open the picture of "Sunset" from its row
    Then the viewer shows "Sunset"
    When the history Worker cannot serve the map art index until the connection is back
    And I reload the page
    Then I should see the message "Couldn’t load the map art. Check your connection and try again."
    And the viewer is closed
    And the trades show in the table

  @map-art
  Scenario: A map nobody sent has a greyed picture icon
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    Then the row of "Unsent" has a greyed picture icon
    And the row of "Garden" has no picture icon

  @map-art
  Scenario: A bundle of maps a trade window showed has a greyed picture icon
    Given a player sent the picture of "Sunset" and saw the bundle "Garden" with 3 maps in its trade window
    And the app is open
    Then the row of "Garden" has a greyed picture icon

  @map-art
  Scenario: A bundle opens the picture of its name that hangs near its shop
    Given players saw "Garden" side by side on a wall next to the shop
    And the app is open
    When I open the picture of "Garden" from its row
    Then the viewer shows "Garden"

  @map-art
  Scenario: The Map Art view shows every picture, where it hangs and who sells it, and follows the search
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    Then the page lists "Chess" then "Sunset"
    And "Chess" is seen at "812, 70, −1204" and "13, 79, −96 in the Nether"
    And "Sunset" is for sale at "Gallery"
    And the page draws its pictures
    And I scroll the Art view to its foot in a short window
    When I show the trades of "Sunset" from its photo
    Then the trades show again
    # The picture itself, not its name: only the trades that sell it, in every shop
    And the search shows the trades of the picture "Sunset"
    And 1 trade should be displayed
    And the want field should contain ""
    And I watch the Art view for changes
    When I go back in the browser
    Then the Art view is as I left it: the same place, nothing drawn again, the focus on "1 trade of Sunset"
    And the page lists "Chess" then "Sunset"
    And the search shows no picture
    When I go forward in the browser
    Then the search shows the trades of the picture "Sunset"
    When I go back in the browser
    When I show only the map art for sale
    Then the page lists only "Sunset"
    When I show every map art picture
    And I search the Buying field for "chess"
    Then the page lists only "Chess"
    And the "Art" tab counts 1
    When I choose the "Trades" tab
    Then the trades show again

  @map-art
  Scenario: Placed lists only the pictures that hang in an item frame
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I show only the map art placed in the world
    Then the page lists only "Chess"

  @map-art
  Scenario: The address opens the Map Art page, and a place shows on the map
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open at the Map Art page
    Then the page lists "Chess" then "Sunset"
    When I show where "Chess" hangs in the Nether on the map
    Then the map shows "Chess" in the Nether

  @map-art
  Scenario: A photo's pin counts where it hangs and shows those places on the Map view as the picture, and Back returns to the photo
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open at the Map Art page
    Then the photo "Chess" has a pin counting 2 places
    And the photo "Sunset" has no pin
    When I press the pin of the photo "Chess"
    Then the map draws the picture "Chess"
    When I go back in the browser
    Then the Map view should be closed
    And the focus is on the pin of the photo "Chess"

  @map-art @touch
  Scenario: On a phone a tall picture's tag stands above its pin, both whole for a finger
    Given players saw "Tower", two maps tall with the shop's "Sunset" on top, hanging in two item frames
    And the screen is a phone's, 390 pixels wide
    And the app is open at the Map Art page
    Then the photo "Tower" has a pin counting 2 places
    And the tag of the photo "Tower" stands above its pin, both whole inside it

  @map-art
  Scenario: Places too far apart to show at once open close up on the newest
    Given players saw "Denied" near spawn, and earlier at the world border
    And the app is open at the Map Art page
    When I press the pin of the photo "Denied"
    Then the map shows the newest place close up, not the whole world

  @map-art
  Scenario: A picture seen at several places shows them all on the Map view, and Back returns to the viewer
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open at the Map Art page
    When I show all the places of "Chess" on the map
    Then the results map offers the "Nether"
    When I press "Escape"
    Then the Map view should stay open
    When I go back in the browser
    Then the Map view should be closed
    And the viewer shows "Chess"

  @map-art
  Scenario: A picture seen in many frames shows the newest 3, the rest on request
    Given players saw "Chess" in 5 item frames
    And the app is open
    When I open the Map Art page
    Then "Chess" shows 3 places and "Show 2 more"
    When I show more places of "Chess"
    Then "Chess" shows all 5 places, newest first

  @map-art
  Scenario: The photos only change size, and a photo opens large with where it hangs
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I choose small photos
    Then the photos are small and show no text
    When I open the photo "Chess"
    Then the viewer shows "Chess" large, seen at "812, 70, −1204" and "13, 79, −96 in the Nether"
    And the photos stayed where they were
    When I go to the next photo
    Then the viewer shows "Sunset"
    When I close the viewer
    And I open the Map Art page again
    Then the photos are small and show no text
    When I press the pin of the photo "Chess"
    Then the results map offers the "Nether"
    When I go back in the browser
    Then the Map view should be closed
    And the photos are small and show no text
    And the focus is on the pin of the photo "Chess"

  @map-art
  Scenario: New shop data keeps the photos drawn where they are; another filter shows its photos from the top
    Given players sent 150 pictures, "Sunset" among them
    And the app is open
    When I open the Map Art page
    And I scroll the Art view to its foot in a short window
    And I mark what the Art view shows
    And the shop no longer sells "Sunset", only "Unsent" and the bundle "Garden"
    Then the Art view kept what it showed, drawn, at the same place
    When I show only the map art for sale
    Then the Art view shows from its top

  @map-art
  Scenario: Maps seen side by side on a wall show as one larger picture
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And the app is open
    When I open the Map Art page
    Then the page lists "Chess" then "Wall"
    And the page shows the wall as one picture of 2 × 1 maps
    And the right map is drawn upside down

  @map-art
  Scenario: Pictures of like colours stand side by side, newest first within their colours
    Given players sent "Sea", "Fire", "Lake" and "Embers", newest first, in two colours
    And the app is open
    When I open the Map Art page
    Then the page lists "Sea", "Lake", "Fire" and "Embers"

  @map-art
  Scenario: Each group of like pictures starts a new line
    Given players sent three pictures of water and three of fire, mixed
    And the app is open
    When I open the Map Art page
    Then the water pictures stand on a line of their own, and so do the fire pictures

  @map-art
  Scenario: A trusted player drags a picture into another group, and lets the colours group it again
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    Then a line with its count and colours sets the fire pictures apart
    When I arrange and drag "Water 1" onto the fire pictures
    Then "Water 1" stands with the fire pictures, in a group made by hand
    And the sync Worker was told to put those 4 maps in one group
    When I ungroup the group of "Water 1"
    Then the water pictures stand on a line of their own, and so do the fire pictures

  @map-art
  Scenario: A trusted player drags maps together into one picture, and removes it again
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I pick "Chess" and "Sunset" to arrange
    And I drag the first map onto the middle of the grid
    And I drag the next map onto the bin
    Then the picture needs another map
    When I cancel and arrange the picked maps again
    And I drag the first map onto the middle of the grid
    And I drag the next map to the right of it
    And I save the picture as "Chess at sunset"
    Then the sync Worker saved "Chess at sunset" as 2 × 1 maps
    And the page shows "Chess at sunset" as one picture of 2 × 1 maps
    When I remove "Chess at sunset" from the website
    Then the sync Worker removed it
    And the page no longer shows "Chess at sunset"

  @map-art @back
  Scenario: Back and Forward, again and again, between a picture's trades and the Art view keep the Art view's place
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I scroll the page halfway down in a short window
    And I show the trades of "Sunset" from its photo, where the page is
    And I go back in the browser
    Then the page lists "Chess" then "Sunset"
    And the page is back where I left it
    When I go forward in the browser
    Then the trades show again
    When I go back in the browser
    Then the page is back where I left it
    When I go forward in the browser
    And I go back in the browser
    And I go forward in the browser
    And I go back in the browser
    Then the page is back where I left it

  @map-art
  Scenario: Pictures can be sorted by Colour, Last added, or Size, and the choice is kept
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And the app is open
    When I open the Map Art page
    Then the page lists "Chess" then "Wall"
    When I sort the map art by "Size"
    Then the page lists "Wall" then "Chess"
    When I open the Map Art page again
    Then the page lists "Wall" then "Chess"
    When I sort the map art by "Last added"
    Then the page lists "Chess" then "Wall"
    When I sort the map art by "Colour"
    Then the page lists "Chess" then "Wall"

  @map-art @keyboard
  Scenario: Arrow keys switch the map art sort order
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And the app is open at the Map Art page
    When I step through the map art sort with the keyboard twice
    Then the page lists "Wall" then "Chess"

  @map-art @touch
  Scenario: On a phone, map art can be sorted by Size and Last added with taps
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own
    And the screen is a phone's, 390 pixels wide
    And the app is open at the Map Art page
    When I tap the "Size" map art sort
    Then the page lists "Wall" then "Chess"
    When I tap the "Added" map art sort
    Then the page lists "Chess" then "Wall"

  @map-art @back
  Scenario: A picture's trades are its own, whatever they are called; the address keeps the picture, and its pill removes it
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I show the trades of "Sunset" from its photo
    Then the search shows the trades of the picture "Sunset"
    And 1 trade should be displayed
    When I reload the page
    Then the search shows the trades of the picture "Sunset"
    And 1 trade should be displayed
    When I remove the "Sunset" pill
    Then the search shows no picture
    And more than 1 trade should be displayed